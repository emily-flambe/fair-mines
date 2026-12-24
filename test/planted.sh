#!/bin/bash
# Plants one bug at a time in the referee, and checks that the prover refuses each.
set -euo pipefail
source_file=referee/src/lib.rt
original=$(mktemp)
cp "$source_file" "$original"
trap 'cp "$original" "$source_file"' EXIT

if ! bazel run //referee:referee.dev > planted.log 2>&1; then
  tail -40 planted.log
  echo "the referee has open goals before any bug is planted"
  exit 1
fi

refuses() { # NAME, OLD TEXT, NEW TEXT
  cp "$original" "$source_file"
  OLD=$2 NEW=$3 python3 - "$source_file" <<'PY'
import os, sys
path = sys.argv[1]
text = open(path).read()
old = os.environ["OLD"]
assert text.count(old) >= 1, f"not in the source: {old}"
open(path, "w").write(text.replace(old, os.environ["NEW"], 1))
PY
  if bazel run //referee:referee.dev > planted.log 2>&1; then
    echo "MISSED: $1"
    exit 1
  fi
  echo "refused: $1"
  grep -m1 -E '^    goal' planted.log | cut -c1-200 || grep -m1 -A3 '^error: ' planted.log | cut -c1-300
}

refuses "names the clicked square as the safe one" "safe: Some(safe)" "safe: Some(c)"
refuses "says that a guess was forced when it wasn't" "clear, c, false)" "clear, c, true)"
refuses "says that a forced guess was safe" "clear, c, true)" "clear, c, false)"
refuses "kills on a square that had to be clear" "return open(w, board, hint, clear, c, false);" "return Turn::Boom { layout: clear, safe: None };"
refuses "gives up on layouts that fit" "partial) > board[i]" "partial) >= board[i]"
refuses "shows mines that don't match a number" "if mines_around(w, i, layout) != board[i] {" "if false {"
refuses "opens a square with a wrong number" "next[i] = mines_around(w, i, layout);" "next[i] = mines_around(w, c, layout);"
refuses "calls the game won too early" "if let Some(_layout) = find(w, board, hint, i, 0) {" "if let Some(_layout) = find(w, board, hint, i, 1) {"
refuses "tries the same value of a square twice" "with(&partial, c, 1 - first)" "with(&partial, c, first)"
echo "every planted bug was refused"
