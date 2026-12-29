#!/bin/sh
# The harness on the release it measures, in minutes: its checks, the build, and what it asks of Menisk. check.sh <folder>
# It always ends green: the last line of checked.txt says whether all of it passed.
set -u
mkdir -p "$1"
(
  set -ex
  bun install --frozen-lockfile
  bunx tsc --noEmit
  bunx biome check bench
  bun scripts/test.ts ./bench/claims.test.ts ./bench/order.test.ts
  sh bench/build.sh "$1/program"
  export HOME="$1/home"
  mkdir -p "$HOME"
  "$1/program/menisk" mode
  "$1/program/menisk" run --fresh -- true
  "$1/program/menisk" explain -- pnpm exec tsc
) >"$1/checked.txt" 2>&1
code=$?
echo "check ended with $code" >>"$1/checked.txt"
cat "$1/checked.txt"
rm -rf "$1/program" "$1/home"
exit 0
