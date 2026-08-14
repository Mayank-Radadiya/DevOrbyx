#!/usr/bin/env bash
set -e

CONTAINER_NAME="devorbyx-redis"
MAX_ATTEMPTS=30
ATTEMPT=0

echo "🔍 Verifying Redis connection on container '${CONTAINER_NAME}'..."

until docker exec "${CONTAINER_NAME}" redis-cli ping > /dev/null 2>&1 || [ $ATTEMPT -eq $MAX_ATTEMPTS ]; do
  ATTEMPT=$((ATTEMPT+1))
  echo "⏳ Waiting for Redis container... (${ATTEMPT}/${MAX_ATTEMPTS})"
  sleep 1
done

if [ $ATTEMPT -eq $MAX_ATTEMPTS ]; then
  echo "❌ Redis container failed to respond to PING within timeout."
  exit 1
fi

PONG=$(docker exec "${CONTAINER_NAME}" redis-cli ping)

if [ "${PONG}" = "PONG" ]; then
  echo "✅ Redis is ready! Response: ${PONG}"
  exit 0
else
  echo "❌ Unexpected response from Redis: ${PONG}"
  exit 1
fi
