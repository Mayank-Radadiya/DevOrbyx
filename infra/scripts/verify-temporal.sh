#!/usr/bin/env bash
set -e

CONTAINER_NAME="devorbyx-temporal"
MAX_ATTEMPTS=60
ATTEMPT=0

echo "🔍 Verifying Temporal Server on container '${CONTAINER_NAME}'..."

until nc -z localhost 7233 > /dev/null 2>&1 || [ $ATTEMPT -eq $MAX_ATTEMPTS ]; do
  ATTEMPT=$((ATTEMPT+1))
  echo "⏳ Waiting for Temporal Server (port 7233)... (${ATTEMPT}/${MAX_ATTEMPTS})"
  sleep 2
done

if [ $ATTEMPT -eq $MAX_ATTEMPTS ]; then
  echo "❌ Temporal Server container failed to start within timeout."
  exit 1
fi

echo "✅ Temporal Server gRPC is listening on port 7233."
echo "🚀 Running end-to-end TypeScript Worker verification script..."

bun run apps/api/src/orchestration/temporal/runner.ts
