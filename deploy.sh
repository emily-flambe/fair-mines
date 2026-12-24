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
npx wrangler deploy
