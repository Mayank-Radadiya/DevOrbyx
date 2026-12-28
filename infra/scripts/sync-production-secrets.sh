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

require_inputs VAULT_ADDR VAULT_TOKEN DOPPLER_PROJECT DOPPLER_CONFIG DOPPLER_TOKEN \
  "${production_keys[@]}"

if ! command -v jq > /dev/null; then
  printf 'Error: jq is required to build Vault payloads.\n' >&2
  exit 1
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

sync_to_vault() {
  local payload=$1
  if curl -q -fs -o /dev/null "${VAULT_ADDR}/v1/sys/health" > /dev/null 2>&1; then
    write_vault_payload prd "$payload"
    write_vault_payload prod "$payload"
    echo "Production secrets synced to Vault."
  else
    echo "Vault is unavailable. Skipping Vault sync." >&2
  fi
}

sync_to_doppler() {
  local key
  local -a configuration=(--project "$DOPPLER_PROJECT" --config "$DOPPLER_CONFIG")
  local -a assignments=(ENVIRONMENT=production NODE_ENV=production)

  if ! command -v doppler > /dev/null; then
    echo "Doppler CLI is unavailable. Skipping Doppler sync." >&2
    return
  fi
  if ! doppler secrets "${configuration[@]}" > /dev/null 2>&1; then
    echo "Doppler authentication or configuration check failed. Skipping Doppler sync." >&2
    return
  fi

  for key in "${doppler_keys[@]}"; do
    assignments+=("$key=${!key}")
  done
  if ! doppler secrets set "${configuration[@]}" "${assignments[@]}" > /dev/null 2>&1; then
    echo "Error: could not sync production secrets to Doppler." >&2
    return 1
  fi
  echo "Production secrets synced to Doppler."
}

run_audit
prod_payload=$(vault_env_payload '' production "${production_keys[@]}")
sync_to_vault "$prod_payload"
sync_to_doppler
