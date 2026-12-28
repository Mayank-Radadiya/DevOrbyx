#!/usr/bin/env bash
set -euo pipefail

prod_keys=(
  DATABASE_URL REDIS_URL TEMPORAL_ADDRESS TEMPORAL_NAMESPACE TEMPORAL_CLOUD_API_KEY
  AUTH_SECRET JWT_SECRET ENCRYPTION_KEY INTERNAL_API_SECRET SLACK_SIGNING_SECRET
  SLACK_CLIENT_ID SLACK_CLIENT_SECRET SLACK_STATE_SECRET STRIPE_SECRET_KEY
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY STRIPE_WEBHOOK_SECRET GITHUB_APP_ID
  GITHUB_APP_PRIVATE_KEY GITHUB_WEBHOOK_SECRET GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET
  ANTHROPIC_API_KEY OPENAI_API_KEY GEMINI_API_KEY LITELLM_PROXY_URL LITELLM_MASTER_KEY
  S3_BUCKET AWS_S3_BUCKET S3_REGION AWS_REGION S3_ACCESS_KEY_ID AWS_ACCESS_KEY_ID
  S3_SECRET_ACCESS_KEY AWS_SECRET_ACCESS_KEY NEXT_PUBLIC_APP_URL WEB_APP_URL
)
seed_keys=(
  DATABASE_URL REDIS_URL TEMPORAL_ADDRESS AUTH_SECRET JWT_SECRET ENCRYPTION_KEY
  ANTHROPIC_API_KEY OPENAI_API_KEY GEMINI_API_KEY GITHUB_APP_ID GITHUB_APP_PRIVATE_KEY
  GITHUB_WEBHOOK_SECRET
)
doppler_keys=(
  DATABASE_URL REDIS_URL TEMPORAL_ADDRESS TEMPORAL_NAMESPACE AUTH_SECRET JWT_SECRET
  ENCRYPTION_KEY INTERNAL_API_SECRET SLACK_SIGNING_SECRET STRIPE_SECRET_KEY
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ANTHROPIC_API_KEY OPENAI_API_KEY
  S3_BUCKET NEXT_PUBLIC_APP_URL
)

check_payload() {
  # Compare every key and value. Keep the captured payload out of test output.
  jq -e --arg env_prefix "$1" --arg environment "$2" \
    --args '
      ( $ARGS.positional | map({key: ., value: env[$env_prefix + .]}) | from_entries
        | .ENVIRONMENT = $environment
        | if $environment == "production" then .NODE_ENV = $environment else . end
      ) as $expected
      | . == {data: $expected}
    ' "${@:3}" > /dev/null 2>&1
}

fake_curl() {
  local token='' body='' url='' status=false route
  while (( $# > 0 )); do
    case "$1" in
      -H|--header)
        if [[ "$2" == 'X-Vault-Token: '* ]]; then token=${2#*: }; fi
        shift 2 ;;
      -d|--data|--data-binary)
        if [[ "$2" == @- ]]; then body=$(cat); else body=$2; fi
        shift 2 ;;
      -X|-o) shift 2 ;;
      -w) status=true; shift 2 ;;
      -*) shift ;;
      *) url=$1; shift ;;
    esac
  done

  printf '%s\n' curl >> "$CALLS"
  [[ "$url" == "$VAULT_ADDR/"* ]] || return 1
  route=${url#"$VAULT_ADDR"}
  if [[ "$route" == /v1/sys/health ]]; then
    if "$status"; then printf '200'; fi
    return 0
  fi

  [[ "$token" == "$VAULT_TOKEN" ]] || return 1
  case "$route" in
    /v1/sys/mounts/secret) ;;
    /v1/secret/data/devorbyx/prod|/v1/secret/data/devorbyx/prd)
      check_payload '' production "${prod_keys[@]}" <<< "$body" || return 1 ;;
    /v1/secret/data/devorbyx/dev)
      check_payload DEV_ development "${seed_keys[@]}" <<< "$body" || return 1 ;;
    /v1/secret/data/devorbyx/staging)
      check_payload STAGING_ staging "${seed_keys[@]}" <<< "$body" || return 1 ;;
    /v1/secret/data/devorbyx/byok/sample-org/anthropic)
      jq -e '. == {data: {api_key: env.BYOK_SAMPLE_API_KEY, provider: "anthropic",
        org_id: "sample-org-123", rate_limit_rpm: 60}}' <<< "$body" >/dev/null 2>&1 || return 1 ;;
    /v1/secret/data/devorbyx/github-app)
      jq -e '. == {data: {app_id: env.DEV_GITHUB_APP_ID, client_id: env.DEV_GITHUB_CLIENT_ID,
        client_secret: env.DEV_GITHUB_CLIENT_SECRET, webhook_secret: env.DEV_GITHUB_WEBHOOK_SECRET,
        private_key: env.DEV_GITHUB_APP_PRIVATE_KEY}}' <<< "$body" >/dev/null 2>&1 || return 1 ;;
    *) return 1 ;;
  esac
  printf '%s\n' "${route##*/}" >> "$CALLS"
  printf '%s' "$VAULT_TOKEN"
}

fake_doppler() {
  printf '%s\n' doppler >> "$CALLS"
  [[ -n "$DOPPLER_TOKEN" && "$1" == secrets ]] || return 1
  shift
  local write=false key value
  if [[ "$1" == set ]]; then write=true; shift; fi
  [[ "$1" == --project && "$2" == "$DOPPLER_PROJECT" &&
     "$3" == --config && "$4" == "$DOPPLER_CONFIG" ]] || return 1
  shift 4
  if "$write"; then
    [[ "$1" == ENVIRONMENT=production && "$2" == NODE_ENV=production ]] || return 1
    shift 2
    for key in "${doppler_keys[@]}"; do
      value=${!key}
      [[ "$1" == "$key=$value" ]] || return 1
      shift
    done
    printf '%s\n' doppler-write >> "$CALLS"
  fi
  [[ $# -eq 0 ]] || return 1
  printf '%s' "$DOPPLER_TOKEN"
  printf '%s' "$DOPPLER_TOKEN" >&2
}

case "${0##*/}" in
  curl) fake_curl "$@"; exit ;;
  doppler) fake_doppler "$@"; exit ;;
  sleep) exit 0 ;;
esac

scripts_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
test_file="$scripts_dir/tests/test_secret_scripts.sh"
temp_dir=$(mktemp -d)
trap 'rm -rf -- "$temp_dir"' EXIT
mkdir "$temp_dir/bin" "$temp_dir/home"
for utility in bash cat dirname grep jq; do
  ln -s "$(command -v "$utility")" "$temp_dir/bin/$utility"
done
for utility in curl doppler sleep; do
  ln -s "$test_file" "$temp_dir/bin/$utility"
done

init_required=(VAULT_ADDR VAULT_TOKEN "${prod_keys[@]}" BYOK_SAMPLE_API_KEY
  DEV_GITHUB_CLIENT_ID DEV_GITHUB_CLIENT_SECRET)
for prefix in DEV_ STAGING_; do
  for key in "${seed_keys[@]}"; do
    init_required+=("$prefix$key")
  done
done
sync_required=(VAULT_ADDR VAULT_TOKEN DOPPLER_PROJECT DOPPLER_CONFIG DOPPLER_TOKEN
  "${prod_keys[@]}")

run_script() {
  local script=$1 omitted=$2 mode=$3 key value
  shift 3
  local -a assignments=()
  local -a bash_args=("$scripts_dir/$script")
  if [[ "$mode" == trace ]]; then
    bash_args=(-x "${bash_args[@]}")
  fi
  for key in "$@"; do
    case "$key" in
      VAULT_ADDR) value=https://fixture-vault.invalid ;;
      STRIPE_SECRET_KEY) value=sk_live_offline_fixture ;;
      NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) value=pk_live_offline_fixture ;;
      GITHUB_APP_PRIVATE_KEY|DEV_GITHUB_APP_PRIVATE_KEY|STAGING_GITHUB_APP_PRIVATE_KEY)
        value="offline_fixture_$key"$'_with_"quotes"\nbackslash\\and$dollar' ;;
      *) value="offline_fixture_$key" ;;
    esac
    if [[ "$key" == "$omitted" ]]; then
      case "$mode" in
        unset) continue ;;
        empty) value='' ;;
        mock) value=mock_offline_fixture ;;
      esac
    fi
    assignments+=("$key=$value")
  done
  : > "$temp_dir/calls"
  env -i HOME="$temp_dir/home" PATH="$temp_dir/bin" CALLS="$temp_dir/calls" \
    "${assignments[@]}" bash "${bash_args[@]}"
}

check_required() {
  local script=$1 mode key output failures=0
  shift
  for key in "$@"; do
    for mode in unset empty; do
      if output=$(run_script "$script" "$key" "$mode" "$@" 2>&1) ||
         [[ "$output" != *"required environment variable $key is unset or empty"* ||
            -s "$temp_dir/calls" ||
            "$output" == *offline_fixture* ]]; then
        if [[ "$failures" -eq 0 ]]; then
          printf 'FAIL %s did not reject %s (%s) before any network CLI call\n' \
            "$script" "$key" "$mode" >&2
        fi
        failures=$((failures + 1))
      fi
    done
  done
  if [[ "$failures" -ne 0 ]]; then
    printf 'FAIL %s failed %d required-input cases\n' "$script" "$failures" >&2
    return 1
  fi
  printf 'PASS %s rejected all %d absent and empty inputs\n' "$script" "$((2 * $#))"
}

check_no_literals() {
  local source_file=$1
  # Catch literal credentials in shell assignments, JSON fields, and fallback expansions.
  local sensitive='[A-Za-z0-9_]*(SECRET|TOKEN|PASSWORD|PRIVATE_KEY|ACCESS_KEY(_ID)?|API_KEY|MASTER_KEY|ENCRYPTION_KEY|DATABASE_URL|REDIS_URL|api_key|client_secret|webhook_secret|private_key)'
  if grep -Eq "\${$sensitive:[=-][^}]|[[:space:]]$sensitive=[\"']?[^\"'\$[:space:]\\\\]|^$sensitive=[\"']?[^\"'\$[:space:]\\\\]|\"$sensitive\"[[:space:]]*:[[:space:]]*\"[^\$\"]" "$source_file"; then
    printf 'FAIL %s contains a literal secret assignment or fallback\n' "${source_file##*/}" >&2
    return 1
  fi
}

check_success() {
  local script=$1 expected_calls=$2 output
  shift 2
  if ! output=$(run_script "$script" '' trace "$@" 2>&1) ||
     [[ "$output" == *offline_fixture* || "$output" == *fixture-vault.invalid* ]] ||
     [[ "$(cat "$temp_dir/calls")" != "$expected_calls" ]]; then
    printf 'FAIL %s did not use only the supplied inputs at its write destinations\n' "$script" >&2
    return 1
  fi
  printf 'PASS %s used the supplied inputs for every write\n' "$script"
}

failed=0
check_no_literals "$scripts_dir/init-vault.sh" || failed=1
check_no_literals "$scripts_dir/sync-production-secrets.sh" || failed=1
if [[ -f "$scripts_dir/secret-script-inputs.sh" ]]; then
  check_no_literals "$scripts_dir/secret-script-inputs.sh" || failed=1
fi
check_required init-vault.sh "${init_required[@]}" || failed=1
check_required sync-production-secrets.sh "${sync_required[@]}" || failed=1
check_success init-vault.sh $'curl\ncurl\nsecret\ncurl\ndev\ncurl\nstaging\ncurl\nprod\ncurl\nprd\ncurl\nanthropic\ncurl\ngithub-app' \
  "${init_required[@]}" || failed=1
check_success sync-production-secrets.sh $'curl\ncurl\nprd\ncurl\nprod\ndoppler\ndoppler\ndoppler-write' \
  "${sync_required[@]}" || failed=1

if output=$(run_script sync-production-secrets.sh AUTH_SECRET mock "${sync_required[@]}" 2>&1) ||
   [[ "$output" != *AUTH_SECRET* || "$output" == *offline_fixture* || -s "$temp_dir/calls" ]]; then
  printf 'FAIL sync-production-secrets.sh did not reject the mocked secret without disclosing its value\n' >&2
  failed=1
else
  printf 'PASS sync-production-secrets.sh safely rejected the mocked secret\n'
fi
exit "$failed"
