#!/bin/sh
# One round on one machine. It always ends green, so that no run sends a mail: what fails is written as void, with its
# reason, in the result file, and the summary of the job says it.
# cell.sh <folder> <file> <agents> <round> <projects>
set -u
folder=$1
out=$2
agents=$3
round=$4
projects=$5

void() { bun bench/void.ts "$out" "agents-$agents" "$round" "$1"; }
stage() {
  what=$1
  shift
  void "$what did not finish"
  "$@" || {
    void "$what failed"
    return 1
  }
}
stage "the build" sh bench/build.sh "$folder" &&
  stage "the install" bun bench/prepare.ts "$folder" $(echo "$projects" | tr , ' ') &&
  bun bench/run.ts --round "$round" --seed "$round" --agents "$agents" --projects "$projects" \
    --root "$folder" --out "$out"
bun bench/report.ts "$out" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
exit 0
