#!/usr/bin/env bash
set -e

VAULT_ADDR="${VAULT_ADDR:-http://127.0.0.1:8200}"
VAULT_TOKEN="${VAULT_TOKEN:-devorbyx-vault-root-token}"

echo "🔍 Verifying HashiCorp Vault status at ${VAULT_ADDR}..."

# 1. Check health
HEALTH_STATUS=$(curl -s -o /dev/null -w "%{http_code}" "${VAULT_ADDR}/v1/sys/health")
if [ "$HEALTH_STATUS" != "200" ] && [ "$HEALTH_STATUS" != "429" ] && [ "$HEALTH_STATUS" != "472" ] && [ "$HEALTH_STATUS" != "473" ]; then
  echo "❌ Vault health check failed (HTTP status ${HEALTH_STATUS})."
  echo "Make sure Vault is running (e.g. docker compose -f infra/docker-compose.yml up -d vault)"
  exit 1
fi
echo "✅ Vault health check passed (HTTP ${HEALTH_STATUS})."

# 2. Check secret engine and test write/read on dev path
echo "🧪 Testing KV-v2 write and read on secret/devorbyx/test-secret..."
TEST_PAYLOAD='{"data": {"ping": "pong", "timestamp": "'$(date +%s)'"}}'

WRITE_RESP=$(curl -s -f -H "X-Vault-Token: ${VAULT_TOKEN}" \
                  -H "Content-Type: application/json" \
                  -X POST \
                  -d "${TEST_PAYLOAD}" \
                  "${VAULT_ADDR}/v1/secret/data/devorbyx/test-secret")

READ_RESP=$(curl -s -f -H "X-Vault-Token: ${VAULT_TOKEN}" \
                 "${VAULT_ADDR}/v1/secret/data/devorbyx/test-secret")

PING_VAL=$(echo "${READ_RESP}" | grep -o '"ping":"pong"' || true)

if [ -n "$PING_VAL" ]; then
  echo "✅ KV-v2 Secret write & read verified successfully!"
else
  echo "❌ Failed to read back test secret from Vault."
  echo "Response: ${READ_RESP}"
  exit 1
fi

# Clean up test secret
curl -s -H "X-Vault-Token: ${VAULT_TOKEN}" \
     -X DELETE \
     "${VAULT_ADDR}/v1/secret/metadata/devorbyx/test-secret" > /dev/null 2>&1 || true

# 3. Check dev environment secrets exist
DEV_SECRETS=$(curl -s -f -H "X-Vault-Token: ${VAULT_TOKEN}" \
                   "${VAULT_ADDR}/v1/secret/data/devorbyx/dev" || true)

if echo "${DEV_SECRETS}" | grep -q "DATABASE_URL"; then
  echo "✅ devorbyx/dev secrets are populated and accessible."
else
  echo "⚠️ devorbyx/dev secrets not found. Running init-vault.sh to seed..."
  bash "$(dirname "$0")/init-vault.sh"
fi

echo "🚀 HashiCorp Vault is fully operational and verified!"
