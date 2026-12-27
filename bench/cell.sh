#!/bin/sh
# One cell of the matrix. It always ends green, so that no run sends a mail: what fails is written as void, with its
# reason, in the result file, and the summary of the job says it.
# cell.sh <folder> <file> <case> <agents> <round>
set -u
folder=$1
out=$2
name=$3
agents=$4
round=$5

void() { bun bench/void.ts "$out" "$name" "$round" "$1"; }
stage() {
  what=$1
  shift
  void "$what did not finish"
  "$@" || {
    void "$what failed"
    return 1
  }
}
# A runner that the memory can take down is protected on Linux only: macOS has no such limit to set.
limit=""
[ "$(uname)" != Linux ] || limit="sh bench/limited.sh"

stage "the build" sh bench/setup.sh "$folder" &&
  stage "the install" bun bench/prepare.ts "$folder" &&
  $limit bun bench/run.ts --case "$name" --round "$round" --seed "$round" --agents "$agents" \
    --root "$folder" --menisk "$folder/menisk" --out "$out"
bun bench/report.ts "$out" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
exit 0
