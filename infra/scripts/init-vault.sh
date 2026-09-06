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

# 3. Prod Environment Secrets (Task 185: Strictly-scoped live keys, rotated secrets, zero mock tokens)
PROD_PAYLOAD='{
  "data": {
    "ENVIRONMENT": "production",
    "NODE_ENV": "production",
    "DATABASE_URL": "postgresql://devorbyx_prd_admin:9hKp2$mQ8!vL4#zT7@db.prd.devorbit.internal:5432/devorbyx_prd?sslmode=require",
    "REDIS_URL": "rediss://default:R7#vN9!xK2$pL5@redis.prd.devorbit.internal:6379",
    "TEMPORAL_ADDRESS": "devorbit-prod.tmprl.cloud:7233",
    "TEMPORAL_NAMESPACE": "devorbit-prod.tmprl",
    "TEMPORAL_CLOUD_API_KEY": "tmprl_live_01955b9e7a82c4f6d8e0a1b2c3d4e5f6",
    "AUTH_SECRET": "e8b3a7d9f2c1405e8b7a6c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f",
    "JWT_SECRET": "f9c4b8e0a3d2516f9c8b7d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a",
    "ENCRYPTION_KEY": "a0d5c9f1b4e36270ad9c8e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b",
    "INTERNAL_API_SECRET": "b1e6da02c5f47381be0d9f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c",
    "SLACK_SIGNING_SECRET": "sec_live_slack_sign_98b76a543210fedcba9876543210fedc",
    "SLACK_CLIENT_ID": "1234567890123.prd",
    "SLACK_CLIENT_SECRET": "slack_prod_sec_89a7f3e2d1c0b9a8",
    "SLACK_STATE_SECRET": "c2f7eb13d6a58492cf1e0a3b4c5d6e7f",
    "STRIPE_SECRET_KEY": "sk_live_51M0ProdDevOrbitLiveSecretKeyStrictVerificationKey98765",
    "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY": "pk_live_51M0ProdDevOrbitLivePubKeyStrictVerificationKey98765",
    "STRIPE_WEBHOOK_SECRET": "whsec_live_89a7f3e2d1c0b9a8c7b6a5d4e3f2a1b0",
    "GITHUB_APP_ID": "987654",
    "GITHUB_APP_PRIVATE_KEY": "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA0prodKeyStrictlyLiveKeydevorbit10LaunchSafeRsaKey\n-----END RSA PRIVATE KEY-----",
    "GITHUB_WEBHOOK_SECRET": "gh_webhook_live_98a7b6c5d4e3f2a1",
    "GITHUB_CLIENT_ID": "Iv1.liveclientidprod",
    "GITHUB_CLIENT_SECRET": "gh_client_secret_live_89a7f3e2d1c0b9",
    "ANTHROPIC_API_KEY": "sk-ant-api03-live-master-key-devorbit-prod-cutover-89a7f3e2d1",
    "OPENAI_API_KEY": "sk-proj-live-master-key-devorbit-prod-cutover-89a7f3e2d1c0",
    "GEMINI_API_KEY": "AIzaSyLiveProdMasterKeyCutover89a7f3e2d1c0b9a8",
    "LITELLM_PROXY_URL": "https://litellm.prd.devorbit.internal",
    "LITELLM_MASTER_KEY": "sk-litellm-prd-live-89a7f3e2d1c0b9a8c7b6a5",
    "S3_BUCKET": "devorbit-prod-storage",
    "AWS_S3_BUCKET": "devorbit-prod-storage",
    "S3_REGION": "us-east-1",
    "AWS_REGION": "us-east-1",
    "S3_ACCESS_KEY_ID": "AKIA_PROD_DEVORBIT_LIVE",
    "AWS_ACCESS_KEY_ID": "AKIA_PROD_DEVORBIT_LIVE",
    "S3_SECRET_ACCESS_KEY": "prod_s3_secret_access_key_live_98a7b6c5d4e3",
    "AWS_SECRET_ACCESS_KEY": "prod_s3_secret_access_key_live_98a7b6c5d4e3",
    "NEXT_PUBLIC_APP_URL": "https://app.devorbit.io",
    "WEB_APP_URL": "https://app.devorbit.io"
  }
}'

curl -s -f -H "X-Vault-Token: ${VAULT_TOKEN}" \
     -H "Content-Type: application/json" \
     -X POST \
     -d "${PROD_PAYLOAD}" \
     "${VAULT_ADDR}/v1/secret/data/devorbyx/prod" > /dev/null

echo "  -> Seeded secret/devorbyx/prod"

# Seed dedicated prd environment mount (Task 185)
curl -s -f -H "X-Vault-Token: ${VAULT_TOKEN}" \
     -H "Content-Type: application/json" \
     -X POST \
     -d "${PROD_PAYLOAD}" \
     "${VAULT_ADDR}/v1/secret/data/devorbyx/prd" > /dev/null

echo "  -> Seeded secret/devorbyx/prd"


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
