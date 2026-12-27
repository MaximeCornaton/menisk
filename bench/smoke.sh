#!/bin/sh
# The setup, proved on one small job before the matrix: build, install, one project's commands alone and one command
# through Menisk, all inside the limit. It ends green; `ok=true` in its output lets the matrix start.
# smoke.sh <folder>
set -u
folder=$1
if sh bench/setup.sh "$folder" &&
  bun bench/prepare.ts "$folder" outline &&
  sh bench/limited.sh bun bench/alone.ts --root "$folder" --only outline &&
  sh bench/limited.sh sh -c 'test "$CI" = true && "$0" run -- true' "$folder/menisk"; then
  echo "ok=true" >>"$GITHUB_OUTPUT"
  echo "setup: passes" >>"$GITHUB_STEP_SUMMARY"
else
  echo "setup: void, see the log of the job" >>"$GITHUB_STEP_SUMMARY"
fi
exit 0
