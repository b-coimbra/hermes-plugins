#!/usr/bin/env bash
# Installs the Token Optimizer band into Hermes. Needs the token-optimizer plugin first.
set -euo pipefail

BASE=https://raw.githubusercontent.com/b-coimbra/hermes-plugins/main/hermes-token-band
BACKEND="$HOME/.hermes/plugins/token-optimizer-band"
DESKTOP="$HOME/.hermes/desktop-plugins/token-optimizer-band"

mkdir -p "$BACKEND/dashboard" "$DESKTOP"
for f in plugin.yaml __init__.py dashboard/manifest.json dashboard/plugin_api.py; do
  curl -fsSL "$BASE/$f" -o "$BACKEND/$f"
done
curl -fsSL "$BASE/desktop/plugin.js" -o "$DESKTOP/plugin.js"
hermes plugins enable token-optimizer-band

echo "Installed. In the Hermes desktop app, press ⌘K and run 'Reload desktop plugins'."
