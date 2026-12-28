#!/usr/bin/env bash
set +x
set -euo pipefail

# shellcheck source=infra/scripts/secret-script-inputs.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/secret-script-inputs.sh"
require_inputs VAULT_ADDR VAULT_TOKEN

echo "🔍 Verifying HashiCorp Vault status..."

# 1. Check health
HEALTH_STATUS=$(curl -q -s -o /dev/null -w "%{http_code}" "${VAULT_ADDR}/v1/sys/health")
if [ "$HEALTH_STATUS" != "200" ] && [ "$HEALTH_STATUS" != "429" ] && [ "$HEALTH_STATUS" != "472" ] && [ "$HEALTH_STATUS" != "473" ]; then
  echo "❌ Vault health check failed (HTTP status ${HEALTH_STATUS})."
  echo "Make sure Vault is running (e.g. docker compose -f infra/docker-compose.yml up -d vault)"
  exit 1
fi
echo "✅ Vault health check passed (HTTP ${HEALTH_STATUS})."

# 2. Check secret engine and test write/read on dev path
echo "🧪 Testing KV-v2 write and read on secret/devorbyx/test-secret..."
TEST_PAYLOAD='{"data": {"ping": "pong", "timestamp": "'$(date +%s)'"}}'

curl -q -s -f -H "X-Vault-Token: ${VAULT_TOKEN}" \
  -H "Content-Type: application/json" \
  -X POST \
  -d "${TEST_PAYLOAD}" \
  "${VAULT_ADDR}/v1/secret/data/devorbyx/test-secret" > /dev/null

READ_RESP=$(curl -q -s -f -H "X-Vault-Token: ${VAULT_TOKEN}" \
                 "${VAULT_ADDR}/v1/secret/data/devorbyx/test-secret")

if grep -q '"ping":"pong"' <<< "$READ_RESP"; then
  echo "✅ KV-v2 Secret write & read verified successfully!"
else
  echo "❌ Failed to read back test secret from Vault."
  exit 1
fi

# Clean up test secret
curl -q -s -H "X-Vault-Token: ${VAULT_TOKEN}" \
     -X DELETE \
     "${VAULT_ADDR}/v1/secret/metadata/devorbyx/test-secret" > /dev/null 2>&1 || true

# 3. Check dev environment secrets exist
DEV_SECRETS=$(curl -q -s -f -H "X-Vault-Token: ${VAULT_TOKEN}" \
                   "${VAULT_ADDR}/v1/secret/data/devorbyx/dev" || true)

if grep -q "DATABASE_URL" <<< "$DEV_SECRETS"; then
  echo "✅ devorbyx/dev secrets are populated and accessible."
else
  echo "⚠️ devorbyx/dev secrets not found. Seeding requires the init-vault.sh environment inputs."
  # The initializer checks its exported inputs before contacting Vault.
  bash "$(dirname -- "${BASH_SOURCE[0]}")/init-vault.sh"
fi

echo "🚀 HashiCorp Vault is fully operational and verified!"
