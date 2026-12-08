#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "============================================================"
echo "  Lumina Atelier - Studio Launcher (Linux / macOS)"
echo "============================================================"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js is not installed."
  echo "Install Node.js 20 LTS:"
  echo "  Ubuntu / Debian: curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt-get install -y nodejs"
  echo "  Fedora:          sudo dnf install -y nodejs"
  echo "  Arch Linux:      sudo pacman -S nodejs npm"
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "[ERROR] Node.js 18 or higher is required. Found: $(node -v)"
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "[1/2] First-time setup: Installing studio packages..."
  npm install
fi

PORT="${PORT:-3000}"
URL="http://localhost:${PORT}"

open_browser_later() {
  (
    sleep 3
    if command -v xdg-open >/dev/null 2>&1; then
      xdg-open "$URL" >/dev/null 2>&1 || true
    elif command -v open >/dev/null 2>&1; then
      open "$URL" >/dev/null 2>&1 || true
    fi
  ) &
}

if [ "${1:-}" = "--prod" ]; then
  if [ ! -f "dist/index.html" ]; then
    echo "[1/2] Building optimized production bundle..."
    npm run build
  fi
  echo "[2/2] Starting Lumina Atelier in Production Mode on $URL"
  open_browser_later
  exec npm run prod
else
  echo "[2/2] Starting Lumina Atelier Studio on $URL"
  echo "Keep this terminal open while using the studio. Press Ctrl+C to stop."
  echo ""
  open_browser_later
  exec npm run dev
fi
