#!/usr/bin/env bash
set -e

CONTAINER_NAME="devorbyx-postgres"
MAX_ATTEMPTS=30
ATTEMPT=0

echo "🔍 Verifying PostgreSQL and pgvector extension on container '${CONTAINER_NAME}'..."

until docker exec "${CONTAINER_NAME}" pg_isready -U devorbyx -d devorbyx > /dev/null 2>&1 || [ $ATTEMPT -eq $MAX_ATTEMPTS ]; do
  ATTEMPT=$((ATTEMPT+1))
  echo "⏳ Waiting for PostgreSQL container to be ready... (${ATTEMPT}/${MAX_ATTEMPTS})"
  sleep 1
done

if [ $ATTEMPT -eq $MAX_ATTEMPTS ]; then
  echo "❌ PostgreSQL container failed to start within timeout."
  exit 1
fi

EXT_VERSION=$(docker exec "${CONTAINER_NAME}" psql -U devorbyx -d devorbyx -t -A -c "SELECT extversion FROM pg_extension WHERE extname = 'vector';")

if [ -n "${EXT_VERSION}" ]; then
  echo "✅ PostgreSQL is ready and pgvector extension (v${EXT_VERSION}) is loaded!"
  exit 0
else
  echo "❌ PostgreSQL is running, but pgvector extension is NOT loaded."
  exit 1
fi
