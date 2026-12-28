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
  local token='' bearer='' body='' url='' method=GET status=false route
  while (( $# > 0 )); do
    case "$1" in
      -H|--header)
        if [[ "$2" == 'X-Vault-Token: '* ]]; then token=${2#*: }; fi
        if [[ "$2" == 'Authorization: Bearer '* ]]; then bearer=${2#*Bearer }; fi
        shift 2 ;;
      -d|--data|--data-binary)
        if [[ "$2" == @- ]]; then body=$(cat); else body=$2; fi
        shift 2 ;;
      -X) method=$2; shift 2 ;;
      -o) shift 2 ;;
      -w) status=true; shift 2 ;;
      -*) shift ;;
      *) url=$1; shift ;;
    esac
  done

  printf '%s\n' curl >> "$CALLS"
  if [[ "$url" == */health/liveliness && "$bearer" == offline_fixture_LITELLM_MASTER_KEY ]]; then
    printf '%s\n' litellm-authenticated >> "$CALLS"
    printf '200'
    return 0
  fi
  [[ "$url" == "${VAULT_ADDR:-}/"* ]] || return 1
  route=${url#"$VAULT_ADDR"}
  if [[ "$route" == /v1/sys/health ]]; then
    case "${SCENARIO:-}" in
      vault-offline) printf '%s' "$VAULT_TOKEN" >&2; return 7 ;;
      vault-redirect) if "$status"; then printf '302'; fi ;;
      *) if "$status"; then printf '200'; fi ;;
    esac
    return 0
  fi

  [[ "$token" == "${VAULT_TOKEN:-}" ]] || return 1
  case "$route" in
    /v1/secret/data/devorbyx/test-secret)
      if [[ "$method" == GET ]]; then printf '{"data":{"data":{"ping":"pong"}}}'; fi
      return 0 ;;
    /v1/secret/metadata/devorbyx/test-secret) return 0 ;;
    /v1/sys/mounts/secret) ;;
    /v1/secret/data/devorbyx/prod|/v1/secret/data/devorbyx/prd)
      if [[ "${SCENARIO:-}" == vault-write-redirect ]]; then
        if "$status"; then printf '302'; fi
        printf '%s' "$VAULT_TOKEN" >&2
        return 0
      fi
      check_payload '' production "${prod_keys[@]}" <<< "$body" || return 1 ;;
    /v1/secret/data/devorbyx/dev)
      if [[ "$method" == GET ]]; then return 22; fi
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
  if "$status"; then printf '204'; else printf '%s' "$VAULT_TOKEN"; fi
  printf '%s' "$VAULT_TOKEN" >&2
}

fake_doppler() {
  printf '%s\n' doppler >> "$CALLS"
  if [[ "${SCENARIO:-}" == doppler-denied ]]; then
    printf '%s' "$DOPPLER_TOKEN" >&2
    return 1
  fi
  [[ -n "$DOPPLER_TOKEN" && "$1" == secrets ]] || return 1
  shift
  local write=false key value
  if [[ "$1" == set ]]; then write=true; shift; fi
  if "$write" && [[ "${SCENARIO:-}" == doppler-write-denied ]]; then
    printf '%s' "$DOPPLER_TOKEN" >&2
    return 1
  fi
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
  pg_dump)
    printf '%s\n' pg_dump >> "$CALLS"
    [[ "${PGPASSWORD:-}" == offline_fixture_PGPASSWORD ]]
    printf '%s\n' 'SELECT 1;'
    exit ;;
  sleep) exit 0 ;;
esac

scripts_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
test_file="$scripts_dir/tests/test_secret_scripts.sh"
temp_dir=$(mktemp -d)
trap 'rm -rf -- "$temp_dir"' EXIT
mkdir "$temp_dir/bin" "$temp_dir/home"
# GNU xargs resolves its default echo command through this restricted PATH.
for utility in bash cat cut date dirname du echo find grep gzip jq mkdir sed xargs; do
  ln -s "$(type -P "$utility")" "$temp_dir/bin/$utility"
done
for utility in curl doppler pg_dump sleep; do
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

run_script() (
  local script=$1 omitted=$2 mode=$3 key value
  shift 3
  local -a assignments=()
  local -a bash_args=("$scripts_dir/$script")
  if [[ -n "${script_flags:-}" ]]; then
    local -a flags
    read -r -a flags <<< "$script_flags"
    bash_args+=("${flags[@]}")
  fi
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
  cd "$temp_dir/home"
  env -i HOME="$PWD" PATH="$temp_dir/bin" CALLS="$temp_dir/calls" SCENARIO="${scenario:-}" \
    "${assignments[@]}" bash "${bash_args[@]}"
)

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
          printf 'FAIL %s did not reject %s (%s) before contacting an external tool\n' \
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
  local sensitive='[A-Za-z0-9_]*(SECRET|TOKEN|PASSWORD|PRIVATE_KEY|ACCESS_KEY(_ID)?|API_KEY|MASTER_KEY|ENCRYPTION_KEY|DATABASE_URL|REDIS_URL|VAULT_ADDR|api_key|client_secret|webhook_secret|private_key)'
  if grep -Eq '\$\{'"$sensitive:[=-][^}\$]|(^|[[:space:]])$sensitive=[\"']?[^\"'\$[:space:]\\\\]|\"$sensitive\"[[:space:]]*:[[:space:]]*\"[^\$\"]" "$source_file"; then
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

check_failure() {
  local script=$1 label=$2 message=$3 expected_calls=$4 output
  shift 4
  if output=$(run_script "$script" '' normal "$@" 2>&1) ||
     [[ "$output" != *"$message"* || "$output" == *offline_fixture* ||
        "$(cat "$temp_dir/calls")" != "$expected_calls" ]]; then
    printf 'FAIL %s %s\n' "$script" "$label" >&2
    return 1
  fi
  printf 'PASS %s %s\n' "$script" "$label"
}

failed=0
check_no_literals "$scripts_dir/init-vault.sh" || failed=1
check_no_literals "$scripts_dir/sync-production-secrets.sh" || failed=1
check_no_literals "$scripts_dir/verify-vault.sh" || failed=1
check_no_literals "$scripts_dir/backup-db.sh" || failed=1
check_no_literals "$scripts_dir/verify-litellm.sh" || failed=1
if [[ -f "$scripts_dir/secret-script-inputs.sh" ]]; then
  check_no_literals "$scripts_dir/secret-script-inputs.sh" || failed=1
fi
check_required init-vault.sh "${init_required[@]}" || failed=1
check_required sync-production-secrets.sh "${sync_required[@]}" || failed=1
check_required verify-vault.sh VAULT_ADDR VAULT_TOKEN || failed=1
check_required backup-db.sh PGPASSWORD || failed=1
check_required verify-litellm.sh LITELLM_MASTER_KEY || failed=1
check_failure verify-vault.sh 'reports missing seed inputs without starting initializer requests' \
  'required environment variable DATABASE_URL is unset or empty' $'curl\ncurl\ncurl\ncurl\ncurl' \
  VAULT_ADDR VAULT_TOKEN || failed=1
check_success verify-vault.sh \
  $'curl\ncurl\ncurl\ncurl\ncurl\ncurl\ncurl\nsecret\ncurl\ndev\ncurl\nstaging\ncurl\nprod\ncurl\nprd\ncurl\nanthropic\ncurl\ngithub-app' \
  "${init_required[@]}" || failed=1
check_success backup-db.sh pg_dump PGPASSWORD || failed=1
printf 'LITELLM_MASTER_KEY=offline_fixture_LITELLM_MASTER_KEY\n' > "$temp_dir/home/.env"
check_failure verify-litellm.sh 'uses the credential loaded from the env file' \
  'Verifying configured model catalog' $'curl\nlitellm-authenticated\ncurl' || failed=1
rm -- "$temp_dir/home/.env"
check_success init-vault.sh $'curl\ncurl\nsecret\ncurl\ndev\ncurl\nstaging\ncurl\nprod\ncurl\nprd\ncurl\nanthropic\ncurl\ngithub-app' \
  "${init_required[@]}" || failed=1
check_success sync-production-secrets.sh $'curl\ndoppler\ncurl\nprd\ncurl\nprod\ndoppler\ndoppler-write' \
  "${sync_required[@]}" || failed=1
for vault_scenario in vault-offline vault-redirect; do
  scenario=$vault_scenario check_failure sync-production-secrets.sh "fails closed on $vault_scenario" 'Vault is unavailable' curl \
    "${sync_required[@]}" || failed=1
done
scenario=doppler-denied check_failure sync-production-secrets.sh 'fails closed when Doppler access is denied' \
  'Doppler authentication or configuration check failed' $'curl\ndoppler' "${sync_required[@]}" || failed=1
mv "$temp_dir/bin/doppler" "$temp_dir/doppler"
check_failure sync-production-secrets.sh 'fails closed when the Doppler CLI is missing' \
  'Doppler CLI is unavailable' curl "${sync_required[@]}" || failed=1
script_flags=--skip-doppler check_success sync-production-secrets.sh $'curl\ncurl\nprd\ncurl\nprod' \
  VAULT_ADDR VAULT_TOKEN "${prod_keys[@]}" || failed=1
mv "$temp_dir/doppler" "$temp_dir/bin/doppler"
scenario=vault-write-redirect check_failure sync-production-secrets.sh 'rejects an unconfirmed Vault write' \
  'could not write Vault path' $'curl\ndoppler\ncurl' "${sync_required[@]}" || failed=1
scenario=doppler-write-denied check_failure sync-production-secrets.sh 'fails when Doppler rejects a write' \
  'could not sync production secrets to Doppler' $'curl\ndoppler\ncurl\nprd\ncurl\nprod\ndoppler' \
  "${sync_required[@]}" || failed=1
scenario=vault-offline script_flags=--skip-vault check_success sync-production-secrets.sh \
  $'doppler\ndoppler\ndoppler-write' DOPPLER_PROJECT DOPPLER_CONFIG DOPPLER_TOKEN "${doppler_keys[@]}" || failed=1
script_flags=--skip-vualt check_failure sync-production-secrets.sh 'rejects an unknown skip flag' \
  'Unknown option' '' "${sync_required[@]}" || failed=1
script_flags='--skip-vault --skip-doppler' check_failure sync-production-secrets.sh 'requires a destination' \
  'At least one destination is required' '' || failed=1

if output=$(run_script sync-production-secrets.sh AUTH_SECRET mock "${sync_required[@]}" 2>&1) ||
   [[ "$output" != *AUTH_SECRET* || "$output" == *offline_fixture* || -s "$temp_dir/calls" ]]; then
  printf 'FAIL sync-production-secrets.sh did not reject the mocked secret without disclosing its value\n' >&2
  failed=1
else
  printf 'PASS sync-production-secrets.sh safely rejected the mocked secret\n'
fi
exit "$failed"
