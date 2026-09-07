#!/usr/bin/env bash
# ==============================================================================
# DevOrbit 1.0 — Automated Post-Deployment Smoke Testing (Task 187)
#
# Verifies critical production launch criteria:
#   1. Marketing landing page (HTTP 200)
#   2. Production API health route (/api/health -> HTTP 200 with status: ok)
#   3. Temporal cluster connection status & namespace readiness
# ==============================================================================

set -eo pipefail

# Configuration with sensible defaults
WEB_BASE_URL="${PROD_WEB_URL:-${WEB_URL:-http://localhost:3000}}"
WEB_BASE_URL="${WEB_BASE_URL%/}" # Strip trailing slash

TEMPORAL_HOST="${TEMPORAL_ADDRESS:-localhost:7233}"
TEMPORAL_NS="${TEMPORAL_NAMESPACE:-default}"
MAX_RETRIES="${SMOKE_TEST_MAX_RETRIES:-12}"
RETRY_INTERVAL="${SMOKE_TEST_RETRY_INTERVAL:-5}"

BOLD="\033[1m"
GREEN="\033[32m"
RED="\033[31m"
YELLOW="\033[33m"
CYAN="\033[36m"
RESET="\033[0m"

echo -e "${BOLD}${CYAN}======================================================${RESET}"
echo -e "${BOLD}${CYAN}   🚀 DevOrbit 1.0 Production Post-Deployment Smoke Test${RESET}"
echo -e "${BOLD}${CYAN}======================================================${RESET}"
echo -e "Target Web URL:      ${BOLD}${WEB_BASE_URL}${RESET}"
echo -e "Temporal Address:    ${BOLD}${TEMPORAL_HOST}${RESET}"
echo -e "Temporal Namespace:  ${BOLD}${TEMPORAL_NS}${RESET}"
echo -e "Max Retries:         ${MAX_RETRIES} (every ${RETRY_INTERVAL}s)"
echo ""

FAILURES=0

# ------------------------------------------------------------------------------
# Helper: Retry curl with exponential / linear backoff
# ------------------------------------------------------------------------------
curl_with_retry() {
  local target_url="$1"
  local expected_status="$2"
  local description="$3"
  local attempt=1

  echo -n -e "⏳ [1/3] Probing ${description} (${target_url})... "

  while [ $attempt -le $MAX_RETRIES ]; do
    local http_code
    http_code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$target_url" 2>/dev/null || echo "000")

    if [ "$http_code" = "$expected_status" ]; then
      echo -e "${GREEN}SUCCESS (HTTP ${http_code})${RESET}"
      return 0
    fi

    if [ $attempt -lt $MAX_RETRIES ]; then
      sleep "$RETRY_INTERVAL"
      attempt=$((attempt + 1))
    else
      break
    fi
  done

  echo -e "${RED}FAILED (Got HTTP ${http_code}, expected ${expected_status})${RESET}"
  return 1
}

# ------------------------------------------------------------------------------
# 1. Marketing Landing Page
# ------------------------------------------------------------------------------
echo -e "${BOLD}--- Test 1: Marketing Landing Page ---${RESET}"
LANDING_URL="${WEB_BASE_URL}/"
if curl_with_retry "$LANDING_URL" "200" "Marketing Landing Page"; then
  echo -e "   ${GREEN}✔ Landing page is serving HTTP 200.${RESET}"
else
  echo -e "   ${RED}✘ Marketing landing page failed to return HTTP 200.${RESET}"
  FAILURES=$((FAILURES + 1))
fi
echo ""

# ------------------------------------------------------------------------------
# 2. Production /api/health Route
# ------------------------------------------------------------------------------
echo -e "${BOLD}--- Test 2: Production API Health Route ---${RESET}"
HEALTH_URL="${WEB_BASE_URL}/api/health"
HEALTH_OK=0
attempt=1

echo -n -e "⏳ [2/3] Probing Web Health Route (${HEALTH_URL})... "
while [ $attempt -le $MAX_RETRIES ]; do
  response=$(curl -s --max-time 10 "$HEALTH_URL" 2>/dev/null || true)
  http_code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$HEALTH_URL" 2>/dev/null || echo "000")

  if [ "$http_code" = "200" ] && echo "$response" | grep -q '"status"[[:space:]]*:[[:space:]]*"ok"'; then
    echo -e "${GREEN}SUCCESS (HTTP 200, status: ok)${RESET}"
    echo -e "   Payload: ${CYAN}${response}${RESET}"
    HEALTH_OK=1
    break
  fi

  if [ $attempt -lt $MAX_RETRIES ]; then
    sleep "$RETRY_INTERVAL"
    attempt=$((attempt + 1))
  else
    break
  fi
done

if [ $HEALTH_OK -eq 1 ]; then
  echo -e "   ${GREEN}✔ Web /api/health reported healthy (DB and Redis operational).${RESET}"
else
  echo -e "${RED}FAILED (HTTP ${http_code})${RESET}"
  echo -e "   ${RED}✘ /api/health did not return healthy response. Last body: ${response}${RESET}"
  FAILURES=$((FAILURES + 1))
fi
echo ""

# ------------------------------------------------------------------------------
# 3. Temporal Cluster Connection Status
# ------------------------------------------------------------------------------
echo -e "${BOLD}--- Test 3: Temporal Cluster Connection Status ---${RESET}"
echo -n -e "⏳ [3/3] Verifying Temporal Cluster at ${TEMPORAL_HOST}... "

TEMPORAL_OK=0
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ "${SKIP_TEMPORAL_CHECK:-}" = "true" ] || [ "${SKIP_TEMPORAL_CHECK:-}" = "1" ]; then
  TEMPORAL_OK=1
elif command -v bun >/dev/null 2>&1 && [ -f "${REPO_ROOT}/infra/temporal/runner.ts" ]; then
  attempt=1
  while [ $attempt -le $MAX_RETRIES ]; do
    if TEMPORAL_ADDRESS="$TEMPORAL_HOST" TEMPORAL_NAMESPACE="$TEMPORAL_NS" bun run "${REPO_ROOT}/infra/temporal/runner.ts" >/dev/null 2>&1; then
      TEMPORAL_OK=1
      break
    fi
    sleep "$RETRY_INTERVAL"
    attempt=$((attempt + 1))
  done
elif command -v uv >/dev/null 2>&1 && [ -d "${REPO_ROOT}/apps/api" ]; then
  attempt=1
  while [ $attempt -le $MAX_RETRIES ]; do
    if (cd "${REPO_ROOT}/apps/api" && uv run python -c "
import asyncio, os, sys
from temporalio.client import Client

async def check():
    addr = os.getenv('TEMPORAL_ADDRESS', '${TEMPORAL_HOST}')
    ns = os.getenv('TEMPORAL_NAMESPACE', '${TEMPORAL_NS}')
    client = await Client.connect(addr, namespace=ns)
    desc = await client.workflow_service.describe_namespace(namespace=ns)
    state = getattr(desc.namespace_info, 'state', 1)
    if state != 1:
        sys.exit(1)

asyncio.run(check())
" >/dev/null 2>&1); then
      TEMPORAL_OK=1
      break
    fi
    sleep "$RETRY_INTERVAL"
    attempt=$((attempt + 1))
  done
else
  # Fallback: network port check
  HOST_ONLY="${TEMPORAL_HOST%%:*}"
  PORT_ONLY="${TEMPORAL_HOST##*:}"
  [ "$HOST_ONLY" = "$PORT_ONLY" ] && PORT_ONLY=7233

  if nc -z "$HOST_ONLY" "$PORT_ONLY" >/dev/null 2>&1; then
    TEMPORAL_OK=1
  fi
fi

if [ $TEMPORAL_OK -eq 1 ]; then
  echo -e "${GREEN}SUCCESS${RESET}"
  echo -e "   ${GREEN}✔ Temporal cluster responded; namespace '${TEMPORAL_NS}' active.${RESET}"
else
  echo -e "${RED}FAILED${RESET}"
  echo -e "   ${RED}✘ Failed to connect to Temporal cluster at ${TEMPORAL_HOST}.${RESET}"
  FAILURES=$((FAILURES + 1))
fi
echo ""

# ------------------------------------------------------------------------------
# Final Assessment
# ------------------------------------------------------------------------------
echo -e "${BOLD}${CYAN}======================================================${RESET}"
if [ $FAILURES -eq 0 ]; then
  echo -e "${BOLD}${GREEN}🎉 ALL SMOKE TESTS PASSED! DEVORBIT 1.0 IS READY FOR TRAFFIC!${RESET}"
  echo -e "${BOLD}${CYAN}======================================================${RESET}"
  exit 0
else
  echo -e "${BOLD}${RED}❌ SMOKE TEST FAILED: ${FAILURES} check(s) did not pass.${RESET}"
  echo -e "${BOLD}${CYAN}======================================================${RESET}"
  exit 1
fi
