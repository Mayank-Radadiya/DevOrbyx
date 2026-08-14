#!/usr/bin/env bash
set -e

VAULT_ADDR="${VAULT_ADDR:-http://127.0.0.1:8200}"
VAULT_TOKEN="${VAULT_TOKEN:-devorbyx-vault-root-token}"

echo "🔐 Initializing and seeding HashiCorp Vault at ${VAULT_ADDR}..."

# Wait for Vault to be responsive
MAX_RETRIES=30
COUNT=0
until curl -s -o /dev/null -w "%{http_code}" "${VAULT_ADDR}/v1/sys/health" | grep -q -E "200|429|472|473" || [ $COUNT -eq $MAX_RETRIES ]; do
  COUNT=$((COUNT+1))
  echo "⏳ Waiting for Vault API to be accessible (${COUNT}/${MAX_RETRIES})..."
  sleep 1
done

if [ $COUNT -eq $MAX_RETRIES ]; then
  echo "❌ Vault is not reachable at ${VAULT_ADDR}."
  exit 1
fi

echo "✅ Vault is responsive."

# Ensure KV-v2 engine is enabled at secret/
# In dev mode, secret/ is already mounted as kv v2, but we ensure it idempotently
curl -s -H "X-Vault-Token: ${VAULT_TOKEN}" \
     -X POST \
     -d '{"type":"kv","options":{"version":"2"}}' \
     "${VAULT_ADDR}/v1/sys/mounts/secret" > /dev/null 2>&1 || true

echo "🌱 Seeding environments (dev, staging, prod)..."

# 1. Dev Environment Secrets
curl -s -f -H "X-Vault-Token: ${VAULT_TOKEN}" \
     -H "Content-Type: application/json" \
     -X POST \
     -d '{
       "data": {
         "ENVIRONMENT": "development",
         "DATABASE_URL": "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx",
         "REDIS_URL": "redis://localhost:6379",
         "TEMPORAL_ADDRESS": "localhost:7233",
         "AUTH_SECRET": "devorbyx_dev_auth_secret_32chars_long_key!!",
         "JWT_SECRET": "devorbyx_dev_jwt_secret_32chars_long_key!!",
         "ENCRYPTION_KEY": "devorbyx_dev_aes_key_32chars_secure!!",
         "ANTHROPIC_API_KEY": "mock_anthropic_dev_key_sk_ant_12345",
         "OPENAI_API_KEY": "mock_openai_dev_key_sk_proj_12345",
         "GEMINI_API_KEY": "mock_gemini_dev_key_AIzaSy12345",
         "GITHUB_APP_ID": "123456",
         "GITHUB_APP_PRIVATE_KEY": "-----BEGIN RSA PRIVATE KEY-----\nMOCK_DEV_KEY\n-----END RSA PRIVATE KEY-----",
         "GITHUB_WEBHOOK_SECRET": "devorbyx_github_webhook_secret_dev"
       }
     }' \
     "${VAULT_ADDR}/v1/secret/data/devorbyx/dev" > /dev/null

echo "  -> Seeded secret/devorbyx/dev"

# 2. Staging Environment Secrets
curl -s -f -H "X-Vault-Token: ${VAULT_TOKEN}" \
     -H "Content-Type: application/json" \
     -X POST \
     -d '{
       "data": {
         "ENVIRONMENT": "staging",
         "DATABASE_URL": "postgresql://devorbyx_stg:stg_secure_pass@staging-db.internal:5432/devorbyx_stg",
         "REDIS_URL": "redis://staging-redis.internal:6379",
         "TEMPORAL_ADDRESS": "staging-temporal.internal:7233",
         "AUTH_SECRET": "devorbyx_stg_auth_secret_replace_in_prod!",
         "JWT_SECRET": "devorbyx_stg_jwt_secret_replace_in_prod!",
         "ENCRYPTION_KEY": "devorbyx_stg_aes_key_replace_in_prod!",
         "ANTHROPIC_API_KEY": "mock_anthropic_staging_key",
         "OPENAI_API_KEY": "mock_openai_staging_key",
         "GEMINI_API_KEY": "mock_gemini_staging_key",
         "GITHUB_APP_ID": "654321",
         "GITHUB_APP_PRIVATE_KEY": "-----BEGIN RSA PRIVATE KEY-----\nMOCK_STAGING_KEY\n-----END RSA PRIVATE KEY-----",
         "GITHUB_WEBHOOK_SECRET": "devorbyx_github_webhook_secret_staging"
       }
     }' \
     "${VAULT_ADDR}/v1/secret/data/devorbyx/staging" > /dev/null

echo "  -> Seeded secret/devorbyx/staging"

# 3. Prod Environment Secrets (Template placeholders)
curl -s -f -H "X-Vault-Token: ${VAULT_TOKEN}" \
     -H "Content-Type: application/json" \
     -X POST \
     -d '{
       "data": {
         "ENVIRONMENT": "production",
         "DATABASE_URL": "postgresql://devorbyx_prod:prod_secure_pass@prod-db.internal:5432/devorbyx_prod",
         "REDIS_URL": "redis://prod-redis.internal:6379",
         "TEMPORAL_ADDRESS": "prod-temporal.internal:7233",
         "AUTH_SECRET": "prod_auth_secret_must_be_set_in_vault",
         "JWT_SECRET": "prod_jwt_secret_must_be_set_in_vault",
         "ENCRYPTION_KEY": "prod_encryption_key_must_be_set_in_vault",
         "ANTHROPIC_API_KEY": "prod_anthropic_master_key",
         "OPENAI_API_KEY": "prod_openai_master_key",
         "GEMINI_API_KEY": "prod_gemini_master_key",
         "GITHUB_APP_ID": "987654",
         "GITHUB_APP_PRIVATE_KEY": "-----BEGIN RSA PRIVATE KEY-----\nPROD_KEY_PLACEHOLDER\n-----END RSA PRIVATE KEY-----",
         "GITHUB_WEBHOOK_SECRET": "prod_github_webhook_secret"
       }
     }' \
     "${VAULT_ADDR}/v1/secret/data/devorbyx/prod" > /dev/null

echo "  -> Seeded secret/devorbyx/prod"

# 4. BYOK Tenant Secrets (For Task 30 validation)
curl -s -f -H "X-Vault-Token: ${VAULT_TOKEN}" \
     -H "Content-Type: application/json" \
     -X POST \
     -d '{
       "data": {
         "api_key": "sk-ant-api03-tenant-byok-test-key-sample-value",
         "provider": "anthropic",
         "org_id": "sample-org-123",
         "rate_limit_rpm": 60
       }
     }' \
     "${VAULT_ADDR}/v1/secret/data/devorbyx/byok/sample-org/anthropic" > /dev/null

echo "  -> Seeded secret/devorbyx/byok/sample-org/anthropic"

# 5. Dedicated GitHub App Secret Path (For Task 41 validation)
curl -s -f -H "X-Vault-Token: ${VAULT_TOKEN}" \
     -H "Content-Type: application/json" \
     -X POST \
     -d '{
       "data": {
         "app_id": "123456",
         "client_id": "Iv1.mockclientid123",
         "client_secret": "mock_github_client_secret_xyz",
         "webhook_secret": "devorbyx_github_webhook_secret_dev",
         "private_key": "-----BEGIN RSA PRIVATE KEY-----\nMOCK_DEV_RSA_PRIVATE_KEY\n-----END RSA PRIVATE KEY-----"
       }
     }' \
     "${VAULT_ADDR}/v1/secret/data/devorbyx/github-app" > /dev/null

echo "  -> Seeded secret/devorbyx/github-app"

echo "🎉 Vault initialization & seeding completed successfully!"
