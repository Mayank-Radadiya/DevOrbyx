#!/usr/bin/env bash
# ==============================================================================
# DevOrbit — Doppler Secrets Management Setup Helper
# ==============================================================================
set -euo pipefail

echo "🚀 Setting up Doppler CLI for DevOrbit monorepo..."

if ! command -v doppler &> /dev/null; then
  echo "❌ Doppler CLI is not installed."
  echo "Install Doppler CLI: https://docs.doppler.com/docs/install-cli"
  echo "  macOS: brew install dopplerhq/cli/doppler"
  echo "  Linux: curl -Ls https://cli.doppler.com/install.sh | sh"
  exit 0
fi

echo "🔐 Checking Doppler login status..."
doppler me || doppler login

echo "⚙️ Configuring Doppler project 'devorbyx' and environments (dev, staging, prd)..."
doppler setup --project devorbyx || true

echo "✅ Doppler CLI configured successfully for DevOrbit."
