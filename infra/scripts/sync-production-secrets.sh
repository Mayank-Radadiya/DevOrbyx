#!/usr/bin/env bash
# Synchronize production inputs to Doppler and HashiCorp Vault.
set +x
set -euo pipefail

# shellcheck source=infra/scripts/secret-script-inputs.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/secret-script-inputs.sh"

doppler_keys=(
  DATABASE_URL REDIS_URL TEMPORAL_ADDRESS TEMPORAL_NAMESPACE AUTH_SECRET JWT_SECRET
  ENCRYPTION_KEY INTERNAL_API_SECRET SLACK_SIGNING_SECRET STRIPE_SECRET_KEY
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ANTHROPIC_API_KEY OPENAI_API_KEY S3_BUCKET
  NEXT_PUBLIC_APP_URL
)

skip_vault=false
skip_doppler=false
for option in "$@"; do
  case "$option" in
    --skip-vault) skip_vault=true ;;
    --skip-doppler) skip_doppler=true ;;
    --help|-h)
      printf 'Usage: %s [--skip-vault | --skip-doppler]\n' "${0##*/}"
      exit 0 ;;
    *)
      printf 'Error: Unknown option. Use --help for usage.\n' >&2
      exit 1 ;;
  esac
done

if "$skip_vault" && "$skip_doppler"; then
  printf 'Error: At least one destination is required.\n' >&2
  exit 1
fi
if ! "$skip_vault"; then
  require_inputs VAULT_ADDR VAULT_TOKEN "${production_keys[@]}"
  if ! command -v jq > /dev/null; then
    printf 'Error: jq is required to build Vault payloads.\n' >&2
    exit 1
  fi
fi
if ! "$skip_doppler"; then
  require_inputs DOPPLER_PROJECT DOPPLER_CONFIG DOPPLER_TOKEN "${doppler_keys[@]}"
  doppler_configuration=(--project "$DOPPLER_PROJECT" --config "$DOPPLER_CONFIG")
fi

# Audit the production inputs historically managed by Doppler before any writes.
audit_secret_value() {
  local key=$1 value=$2

  if [[ "$value" =~ ^mock_ || "$value" =~ MOCK_ ]]; then
    printf 'Error: %s contains a mock marker.\n' "$key" >&2
    return 1
  fi
  if [[ "$value" =~ localhost || "$value" =~ 127\.0\.0\.1 ]]; then
    printf 'Error: %s points to localhost.\n' "$key" >&2
    return 1
  fi
  if [[ "$value" =~ devorbyx_dev || "$value" =~ replace_in_prod || "$value" =~ must_be_set ]]; then
    printf 'Error: %s contains a development placeholder.\n' "$key" >&2
    return 1
  fi
  if [[ "$key" == STRIPE_SECRET_KEY && "$value" != sk_live_* ]] ||
    [[ "$key" == NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY && "$value" != pk_live_* ]]; then
    printf 'Error: %s must use a live Stripe key format.\n' "$key" >&2
    return 1
  fi
}

run_audit() {
  local key failed=0
  for key in "${doppler_keys[@]}"; do
    audit_secret_value "$key" "${!key}" || failed=1
  done
  if (( failed )); then
    return 1
  fi
  echo "Production secrets passed the audit."
}

check_vault_destination() {
  local status
  if ! status=$(curl -q -fs -o /dev/null -w '%{http_code}' "${VAULT_ADDR}/v1/sys/health" 2>/dev/null) ||
     [[ "$status" != 200 ]]; then
    echo "Error: Vault is unavailable. Use --skip-vault to sync only to Doppler." >&2
    return 1
  fi
}

check_doppler_destination() {
  if ! command -v doppler > /dev/null; then
    echo "Error: Doppler CLI is unavailable. Use --skip-doppler to sync only to Vault." >&2
    return 1
  fi
  if ! doppler secrets "${doppler_configuration[@]}" > /dev/null 2>&1; then
    echo "Error: Doppler authentication or configuration check failed. Use --skip-doppler to sync only to Vault." >&2
    return 1
  fi
}

sync_to_doppler() {
  local key
  local -a assignments=(ENVIRONMENT=production NODE_ENV=production)

  for key in "${doppler_keys[@]}"; do
    assignments+=("$key=${!key}")
  done
  if ! doppler secrets set "${doppler_configuration[@]}" "${assignments[@]}" > /dev/null 2>&1; then
    echo "Error: could not sync production secrets to Doppler." >&2
    return 1
  fi
  echo "Production secrets synced to Doppler."
}

run_audit

# Check both selected destinations before making any writes.
if ! "$skip_vault"; then
  check_vault_destination
fi
if ! "$skip_doppler"; then
  check_doppler_destination
fi

if "$skip_vault"; then
  echo "Vault sync skipped by --skip-vault."
else
  prod_payload=$(vault_env_payload '' production "${production_keys[@]}")
  write_vault_payload prd "$prod_payload"
  write_vault_payload prod "$prod_payload"
  echo "Production secrets synced to Vault."
fi
if "$skip_doppler"; then
  echo "Doppler sync skipped by --skip-doppler."
else
  sync_to_doppler
fi
