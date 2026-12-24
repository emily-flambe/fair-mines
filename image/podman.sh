#!/bin/bash
# Podman for wrangler, which expects Docker.
set -euo pipefail

# This project's logins stay apart from yours.
state=$(cd "$(dirname "$0")/.." && pwd)/.wrangler
mkdir -p "$state"
export REGISTRY_AUTH_FILE=$state/registries.json
[ -e "$REGISTRY_AUTH_FILE" ] || echo '{}' > "$REGISTRY_AUTH_FILE"
pushed=$state/pushed

arguments=()
for argument; do
  # Only Docker's build has this flag.
  [[ $argument == --provenance* ]] || arguments+=("$argument")
done

case "$1 $*" in
  build\ *) rm -f "$pushed" ;;
  push\ *)
    podman "${arguments[@]}" --digestfile "$pushed.digest"
    image=${*: -1}
    echo "[\"${image%:*}@$(cat "$pushed.digest")\"]" > "$pushed"
    exit
    ;;
  # Podman compresses an image as it pushes it, and goes on giving the digest from before.
  image\ *RepoDigests*)
    if [ -e "$pushed" ]; then
      cat "$pushed"
      exit
    fi
    ;;
esac
exec podman "${arguments[@]}"
