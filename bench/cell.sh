#!/bin/sh
# One job: it teaches Menisk, or runs one round with what another job taught it. It always ends green, so that no run
# sends a mail: what fails is written as void, with its reason, in the result file, and the summary of the job says it.
# cell.sh <folder> <file> <teach|round> <agents> <round> <projects> <contenders, of a round>
# A round reads the run that taught from TAUGHT_RUN. A teaching leaves cell-taught beside the file.
set -u
folder=$1
out=$2
kind=$3
agents=$4
round=$5
projects=$6
contenders=$7

void() { bun bench/void.ts "$out" "agents-$agents $contenders" "$round" "$1"; }
stage() {
  what=$1
  shift
  void "$what did not finish"
  "$@" || {
    void "$what failed"
    return 1
  }
}
measure() {
  bun bench/run.ts --round "$round" --seed "$round" --agents "$agents" --projects "$projects" \
    --root "$folder" --out "$out" --contenders "$contenders" "$@"
}
ready() {
  stage "the build" sh bench/build.sh "$folder" &&
    stage "the install" bun bench/prepare.ts "$folder" $(echo "$projects" | tr , ' ')
}
if [ "$kind" = teach ]; then
  ready && measure --teach --taught "$(dirname "$out")/cell-taught"
else
  stage "the fetch of what was taught" gh run download "$TAUGHT_RUN" -n "cell-teach-$agents-0" -D "$folder-taught" &&
    ready && measure --taught "$folder-taught/cell-taught"
fi
bun bench/report.ts "$out" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
exit 0
