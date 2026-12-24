#!/bin/bash
# Runs the stages of Rattle's own bootstrap.sh, from the folder rattle/ of its repository.
# That one starts afresh each time. This one goes on from the build/ folder that it finds, so several jobs can share the work.
set -euo pipefail
source bootstrap/steps.sh

export ANTT_CACHE_DIR=$PWD/build/stage1/antt-cache
mkdir -p build/stage{1..5} build/done

stage() { # NAME COMMAND
  [ ! -e "build/done/$1" ] || { echo "Stage $1 is done"; return 0; }
  echo "Stage $1"
  "$2"
  touch "build/done/$1"
}

stage_0() {
  build_antt
  generate_sources
  bootstrap/mounts/generate.sh
}

# It keeps the result of each step in bootstrap.work, and skips those that it has.
stage_1() {
  compile_with_antt build/stage1/bootstrap
}

stage_2() {
  rm -rf build/stage2/*
  compile_with_prover build/stage1/bootstrap build/stage2
  build_image
  link build/stage1/bootstrap build/stage2 rattle --image $image
}

stage_3() {
  rm -rf build/stage3/*
  optimize build/stage2/rattle build/stage3
  link build/stage2/rattle build/stage3 rattle --image $image
}

release_stage() { # NUMBER
  rm -rf "build/stage$1"/*
  optimize "build/stage$(($1 - 1))/rattle" "build/stage$1" -O3 --profile compiler/cli/rattle/profile.txt
  link "build/stage$(($1 - 1))/rattle" "build/stage$1" rattle --image $image
}
stage_4() { release_stage 4; }
stage_5() { release_stage 5; }

for number in 0 1 2 3 4 5; do
  stage "$number" "stage_$number"
done
diff --recursive --brief build/stage4 build/stage5
install build/stage5/rattle build/rattle
echo "Stages 4 and 5 are equal."
