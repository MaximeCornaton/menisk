#!/bin/sh
# The versions in turn, several times over: sh pairs.sh <rounds> <seconds a side> <waiting jobs> <polling processes>
# main is what is published, quiet-poll the change measured, first-minutes the version that will ship.
set -e
here=$(cd "$(dirname "$0")" && pwd)
versions='main quiet-poll first-minutes'
mkdir -p "$here/db" "$here/home"
for version in $versions; do
  mkdir -p "$here/sides/$version"
  git -C "$here/../.." archive "origin/$version" src package.json | tar -x -C "$here/sides/$version"
done
round=1
while [ "$round" -le "$1" ]; do
  echo "round $round"
  for version in $versions; do
    HOME="$here/home" bun "$here/replay.ts" main "$version" "$2" "$3" "$4"
  done
  round=$((round + 1))
done
