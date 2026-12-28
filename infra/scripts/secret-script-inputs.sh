#!/usr/bin/env bash
# Shared production input contract and Vault serialization for the secret scripts.
# shellcheck disable=SC2034
production_keys=(
  DATABASE_URL REDIS_URL TEMPORAL_ADDRESS TEMPORAL_NAMESPACE TEMPORAL_CLOUD_API_KEY
  AUTH_SECRET JWT_SECRET ENCRYPTION_KEY INTERNAL_API_SECRET SLACK_SIGNING_SECRET
  SLACK_CLIENT_ID SLACK_CLIENT_SECRET SLACK_STATE_SECRET STRIPE_SECRET_KEY
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY STRIPE_WEBHOOK_SECRET GITHUB_APP_ID
  GITHUB_APP_PRIVATE_KEY GITHUB_WEBHOOK_SECRET GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET
  ANTHROPIC_API_KEY OPENAI_API_KEY GEMINI_API_KEY LITELLM_PROXY_URL LITELLM_MASTER_KEY
  S3_BUCKET AWS_S3_BUCKET S3_REGION AWS_REGION S3_ACCESS_KEY_ID AWS_ACCESS_KEY_ID
  S3_SECRET_ACCESS_KEY AWS_SECRET_ACCESS_KEY NEXT_PUBLIC_APP_URL WEB_APP_URL
)

# Reject unset or empty inputs before contacting any destination.
require_inputs() {
  local key
  for key in "$@"; do
    if [[ -z "${!key:-}" ]]; then
      printf 'Error: required environment variable %s is unset or empty.\n' "$key" >&2
      return 1
    fi
  done
}

# Encode environment values as JSON strings, including multiline private keys.
vault_env_payload() {
  local prefix=$1 environment=$2
  shift 2
  jq -cn --arg prefix "$prefix" --arg environment "$environment" --args '
    reduce $ARGS.positional[] as $key ({}; .[$key | ltrimstr($prefix)] = env[$key])
    | .ENVIRONMENT = $environment
    | if $environment == "production" then .NODE_ENV = $environment else . end
    | {data: .}
  ' "$@"
}

# Keep Vault responses out of logs because they may contain secret values.
write_vault_payload() {
  local path=$1 payload=$2 status
  if ! status=$(curl -q -fs -o /dev/null -w '%{http_code}' -H "X-Vault-Token: ${VAULT_TOKEN}" \
    -H "Content-Type: application/json" -X POST --data-binary @- \
    "${VAULT_ADDR}/v1/secret/data/devorbyx/$path" <<< "$payload" 2>/dev/null) ||
    [[ "$status" != 2[0-9][0-9] ]]; then
    printf 'Error: could not write Vault path secret/devorbyx/%s.\n' "$path" >&2
    return 1
  fi
}
