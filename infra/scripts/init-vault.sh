#!/usr/bin/env bash
# Stop inherited tracing before handling any credentials.
set +x
set -euo pipefail

# shellcheck source=infra/scripts/secret-script-inputs.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/secret-script-inputs.sh"

seed_names=(
  DATABASE_URL REDIS_URL TEMPORAL_ADDRESS AUTH_SECRET JWT_SECRET ENCRYPTION_KEY
  ANTHROPIC_API_KEY OPENAI_API_KEY GEMINI_API_KEY GITHUB_APP_ID GITHUB_APP_PRIVATE_KEY
  GITHUB_WEBHOOK_SECRET
)
dev_keys=()
staging_keys=()
for key in "${seed_names[@]}"; do
  dev_keys+=("DEV_$key")
  staging_keys+=("STAGING_$key")
done

require_inputs VAULT_ADDR VAULT_TOKEN "${production_keys[@]}" \
  "${dev_keys[@]}" "${staging_keys[@]}" BYOK_SAMPLE_API_KEY \
  DEV_GITHUB_CLIENT_ID DEV_GITHUB_CLIENT_SECRET

if ! command -v jq > /dev/null; then
  printf 'Error: jq is required to build Vault payloads.\n' >&2
  exit 1
fi

dev_payload=$(vault_env_payload DEV_ development "${dev_keys[@]}")
staging_payload=$(vault_env_payload STAGING_ staging "${staging_keys[@]}")
prod_payload=$(vault_env_payload '' production "${production_keys[@]}")
byok_payload=$(jq -cn '{data: {
  api_key: env.BYOK_SAMPLE_API_KEY,
  provider: "anthropic",
  org_id: "sample-org-123",
  rate_limit_rpm: 60
}}')
github_app_payload=$(jq -cn '{data: {
  app_id: env.DEV_GITHUB_APP_ID,
  client_id: env.DEV_GITHUB_CLIENT_ID,
  client_secret: env.DEV_GITHUB_CLIENT_SECRET,
  webhook_secret: env.DEV_GITHUB_WEBHOOK_SECRET,
  private_key: env.DEV_GITHUB_APP_PRIVATE_KEY
}}')

echo "Initializing and seeding HashiCorp Vault..."
max_retries=30
for ((attempt = 1; attempt <= max_retries; attempt++)); do
  if status=$(curl -q -s -o /dev/null -w '%{http_code}' "${VAULT_ADDR}/v1/sys/health" 2>/dev/null); then
    case "$status" in
      200|429|472|473) break ;;
    esac
  fi
  if (( attempt == max_retries )); then
    printf 'Error: Vault is not reachable.\n' >&2
    exit 1
  fi
  printf 'Waiting for Vault API (%d/%d)...\n' "$attempt" "$max_retries"
  sleep 1
done

# Vault dev mode may already have the KV v2 engine mounted.
curl -q -s -H "X-Vault-Token: ${VAULT_TOKEN}" -X POST \
  -d '{"type":"kv","options":{"version":"2"}}' \
  "${VAULT_ADDR}/v1/sys/mounts/secret" > /dev/null 2>&1 || true

write_vault_payload dev "$dev_payload"
write_vault_payload staging "$staging_payload"
write_vault_payload prod "$prod_payload"
write_vault_payload prd "$prod_payload"
write_vault_payload byok/sample-org/anthropic "$byok_payload"
write_vault_payload github-app "$github_app_payload"

echo "Vault initialization and seeding completed successfully."
