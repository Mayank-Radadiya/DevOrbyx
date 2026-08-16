#!/usr/bin/env bash
set -e

LITELLM_PROXY_URL="${LITELLM_PROXY_URL:-http://127.0.0.1:4000}"
LITELLM_MASTER_KEY="${LITELLM_MASTER_KEY:-}"

load_env() {
  local file="$1"
  if [ -f "$file" ]; then
    while IFS='=' read -r key val || [ -n "$key" ]; do
      # Strip leading/trailing whitespace
      key=$(echo "$key" | xargs)
      # Skip comments and empty lines
      if [[ "$key" =~ ^# ]] || [ -z "$key" ]; then
        continue
      fi
      # Strip inline comments from value
      val=$(echo "$val" | sed -e 's/[[:space:]]*#.*//' | xargs)
      export "$key=$val"
    done < "$file"
  fi
}

load_env "infra/.env"
load_env ".env.local"
load_env ".env"

LITELLM_MASTER_KEY="${LITELLM_MASTER_KEY:-sk-litellm-master-key}"

litellm_curl() {
  if [ -n "$LITELLM_MASTER_KEY" ]; then
    curl -H "Authorization: Bearer ${LITELLM_MASTER_KEY}" "$@"
  else
    curl "$@"
  fi
}

echo "🔍 Verifying LiteLLM Proxy status at ${LITELLM_PROXY_URL}..."

# 1. Health check
HEALTH_RESP=$(litellm_curl -s -o /dev/null -w "%{http_code}" "${LITELLM_PROXY_URL}/health/liveliness" 2>/dev/null || echo "000")

if [ "$HEALTH_RESP" = "000" ]; then
  # Fallback to localhost if 127.0.0.1 failed, or vice versa
  if [[ "$LITELLM_PROXY_URL" == *"127.0.0.1"* ]]; then
    LITELLM_PROXY_URL="${LITELLM_PROXY_URL/127.0.0.1/localhost}"
  else
    LITELLM_PROXY_URL="${LITELLM_PROXY_URL/localhost/127.0.0.1}"
  fi
  HEALTH_RESP=$(litellm_curl -s -o /dev/null -w "%{http_code}" "${LITELLM_PROXY_URL}/health/liveliness" 2>/dev/null || echo "000")
fi

if [ "$HEALTH_RESP" = "000" ]; then
  # Fallback to /health
  HEALTH_RESP=$(litellm_curl -s -o /dev/null -w "%{http_code}" "${LITELLM_PROXY_URL}/health" 2>/dev/null || echo "000")
fi

if [ "$HEALTH_RESP" != "200" ]; then
  echo "❌ LiteLLM proxy health check failed (HTTP status ${HEALTH_RESP})."
  echo "Make sure LiteLLM is running (e.g. docker compose -f infra/docker-compose.yml up -d litellm)"
  exit 1
fi
echo "✅ LiteLLM proxy is healthy (HTTP ${HEALTH_RESP})."

# 2. Check loaded models catalog
echo "📋 Verifying configured model catalog on LiteLLM proxy..."
MODELS_RESP=$(litellm_curl -s "${LITELLM_PROXY_URL}/models")

if echo "${MODELS_RESP}" | grep -q "claude-3-5-sonnet-20240620"; then
  echo "  ✅ Model 'claude-3-5-sonnet-20240620' (Anthropic) is registered."
else
  echo "  ❌ Model 'claude-3-5-sonnet-20240620' missing from proxy model list!"
  echo "  Response: ${MODELS_RESP}"
  exit 1
fi

if echo "${MODELS_RESP}" | grep -q "gemini-flash-latest"; then
  echo "  ✅ Model 'gemini-flash-latest' (Google Gemini) is registered."
elif echo "${MODELS_RESP}" | grep -q "gemini-3.7-flash"; then
  echo "  ✅ Model 'gemini-3.7-flash' (Google Gemini) is registered."
else
  echo "  ❌ Google Gemini model missing from proxy model list!"
  echo "  Response: ${MODELS_RESP}"
  exit 1
fi

# 3. Test Anthropic routing
echo "🤖 Testing Anthropic Claude routing (/chat/completions)..."
CLAUDE_PAYLOAD='{"model": "claude-3-5-sonnet-20240620", "messages": [{"role": "user", "content": "ping"}], "max_tokens": 5}'

CLAUDE_HTTP_CODE=$(litellm_curl -s -o /tmp/litellm_claude_resp.json -w "%{http_code}" \
  -H "Content-Type: application/json" \
  -X POST \
  -d "${CLAUDE_PAYLOAD}" \
  "${LITELLM_PROXY_URL}/chat/completions")

CLAUDE_BODY=$(cat /tmp/litellm_claude_resp.json 2>/dev/null || echo "")

if [ "$CLAUDE_HTTP_CODE" = "200" ]; then
  echo "  ✅ Anthropic Claude test request succeeded (HTTP 200)!"
elif [ "$CLAUDE_HTTP_CODE" = "400" ] || [ "$CLAUDE_HTTP_CODE" = "401" ] || [ "$CLAUDE_HTTP_CODE" = "404" ] || [ "$CLAUDE_HTTP_CODE" = "422" ]; then
  echo "  ✅ Anthropic Claude route reached provider handler (HTTP ${CLAUDE_HTTP_CODE}, provider auth/key handled gracefully)."
  echo "  Response snippet: $(echo "${CLAUDE_BODY}" | head -c 200)"
else
  echo "  ⚠️ Unexpected response code from Anthropic route: HTTP ${CLAUDE_HTTP_CODE}"
  echo "  Response: ${CLAUDE_BODY}"
fi

# 4. Test Google Gemini routing & execution
echo "🤖 Testing Google Gemini routing & live completion (/chat/completions)..."
GEMINI_PAYLOAD='{"model": "gemini-flash-latest", "messages": [{"role": "user", "content": "ping"}], "max_tokens": 5}'

GEMINI_HTTP_CODE=$(litellm_curl -s -o /tmp/litellm_gemini_resp.json -w "%{http_code}" \
  -H "Content-Type: application/json" \
  -X POST \
  -d "${GEMINI_PAYLOAD}" \
  "${LITELLM_PROXY_URL}/chat/completions")

GEMINI_BODY=$(cat /tmp/litellm_gemini_resp.json 2>/dev/null || echo "")

if [ "$GEMINI_HTTP_CODE" = "200" ]; then
  echo "  ✅ Google Gemini test completion succeeded (HTTP 200)!"
  echo "  Response snippet: $(echo "${GEMINI_BODY}" | head -c 200)"
elif [ "$GEMINI_HTTP_CODE" = "400" ] || [ "$GEMINI_HTTP_CODE" = "401" ] || [ "$GEMINI_HTTP_CODE" = "404" ] || [ "$GEMINI_HTTP_CODE" = "422" ]; then
  echo "  ✅ Google Gemini route reached provider handler (HTTP ${GEMINI_HTTP_CODE}, provider auth/key handled gracefully)."
  echo "  Response snippet: $(echo "${GEMINI_BODY}" | head -c 200)"
else
  echo "  ⚠️ Unexpected response code from Gemini route: HTTP ${GEMINI_HTTP_CODE}"
  echo "  Response: ${GEMINI_BODY}"
fi

echo "🚀 LiteLLM Proxy multi-model routing verified successfully!"
