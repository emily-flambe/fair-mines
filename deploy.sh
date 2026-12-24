#!/bin/bash
# Deploys the proved executable from the release "server".
set -euo pipefail
cd "$(dirname "$0")"

gh release download server -R emily-flambe/fair-mines -p fair-mines -p fair-mines.sha256 -D image --clobber
(cd image && shasum -a 256 -c fair-mines.sha256)
chmod +x image/fair-mines

if ! command -v docker > /dev/null; then
  export WRANGLER_DOCKER_BIN=$PWD/image/podman.sh
fi

if npx wrangler secret list 2> /dev/null | grep -q BOARD_KEY; then
  npx wrangler deploy
else
  secrets=$(mktemp)
  trap 'rm -f "$secrets"' EXIT
  echo "BOARD_KEY=$(openssl rand -hex 32)" > "$secrets"
  npx wrangler deploy --secrets-file "$secrets"
fi
