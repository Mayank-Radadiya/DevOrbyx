#!/usr/bin/env bash
set -e

PROJECT_NAME="devorbyx"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DOPPLER_DIR="$(cd "${SCRIPT_DIR}/../doppler" && pwd)"

echo "🌀 DevOrbyx Doppler Setup Utility"
echo "=================================="

# Check if doppler CLI is installed
if ! command -v doppler &> /dev/null; then
  echo "⚠️ Doppler CLI is not installed on this machine."
  echo "👉 Install instructions:"
  echo "   - macOS: brew install dopplerhq/cli/doppler"
  echo "   - Linux: (curl -Ls --tlsv1.2 --proto \"=https\" --retry 3 https://cli.doppler.com/install.sh || wget -t 3 -qO- https://cli.doppler.com/install.sh) | sudo sh"
  echo "   - Or use Docker Vault dev instance locally: bun run infra:up"
  exit 0
fi

# Check login status
if ! doppler me &> /dev/null; then
  echo "🔑 Doppler CLI not authenticated. Running 'doppler login'..."
  doppler login
fi

echo "📦 Creating/verifying Doppler project '${PROJECT_NAME}'..."
doppler projects create "${PROJECT_NAME}" --description "DevOrbyx AI Engineering Platform" 2>/dev/null || echo "ℹ️ Project '${PROJECT_NAME}' already exists."

echo "🌱 Uploading environment configs to Doppler..."

# Upload dev
if [ -f "${DOPPLER_DIR}/dev.env" ]; then
  echo "  -> Uploading dev environment..."
  doppler secrets upload --project "${PROJECT_NAME}" --config dev "${DOPPLER_DIR}/dev.env"
fi

# Upload staging
if [ -f "${DOPPLER_DIR}/staging.env" ]; then
  echo "  -> Uploading staging (stg) environment..."
  doppler secrets upload --project "${PROJECT_NAME}" --config stg "${DOPPLER_DIR}/staging.env" 2>/dev/null || doppler secrets upload --project "${PROJECT_NAME}" --config staging "${DOPPLER_DIR}/staging.env" || true
fi

# Upload prod template
if [ -f "${DOPPLER_DIR}/prod.env" ]; then
  echo "  -> Uploading production (prd) environment..."
  doppler secrets upload --project "${PROJECT_NAME}" --config prd "${DOPPLER_DIR}/prod.env" 2>/dev/null || doppler secrets upload --project "${PROJECT_NAME}" --config prod "${DOPPLER_DIR}/prod.env" || true
fi

echo "🔗 Setting up local Doppler context..."
doppler setup --project "${PROJECT_NAME}" --config dev --no-interactive

echo "🎉 Doppler project '${PROJECT_NAME}' configured successfully!"
echo "You can now run applications with Doppler injection using:"
echo "   doppler run -- bun run dev"
