#!/usr/bin/env bash
# Build the vsix and install it into the local VS Code.
set -euo pipefail
cd "$(dirname "$0")/.."

python3 scripts/package_vsix.py
VSIX="$(ls -t ../ai-completion-switcher-*.vsix | head -1)"

CODE_CLI="${CODE_CLI:-code}"
if ! command -v "$CODE_CLI" >/dev/null 2>&1 && [ -x "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" ]; then
  CODE_CLI="/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"
fi

"$CODE_CLI" --install-extension "$VSIX" --force
echo "installed $VSIX — reload the VS Code window to activate."
