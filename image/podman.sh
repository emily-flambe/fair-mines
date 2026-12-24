#!/bin/bash
# Podman for wrangler, which passes a flag that only Docker's build has.
# This project's logins stay apart from yours.
export REGISTRY_AUTH_FILE=$(cd "$(dirname "$0")/.." && pwd)/.wrangler/registries.json
mkdir -p "$(dirname "$REGISTRY_AUTH_FILE")"
[ -e "$REGISTRY_AUTH_FILE" ] || echo '{}' > "$REGISTRY_AUTH_FILE"

arguments=()
for argument; do
  [[ $argument == --provenance* ]] || arguments+=("$argument")
done
exec podman "${arguments[@]}"
