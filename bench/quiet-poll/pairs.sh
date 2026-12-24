#!/bin/sh
# The versions in turn, several times over: sh pairs.sh <rounds> <seconds a side> <waiting jobs> <polling processes>
# A process holds one row of the queue: for 80 waiting jobs beside the 10 that run, 90 processes.
# A version is a tag or a branch of origin. One that is gone stops the measure before it starts.
set -e
here=$(cd "$(dirname "$0")" && pwd)
versions='v0.9.0 release-0.10.0'
mkdir -p "$here/db" "$here/home"
for version in $versions; do
  mkdir -p "$here/sides/$version"
  commit=$(git -C "$here/../.." rev-parse --verify --quiet "refs/tags/$version^{commit}" || git -C "$here/../.." rev-parse --verify "origin/$version^{commit}")
  git -C "$here/../.." archive -o "$here/sides/$version.tar" "$commit" src package.json
  tar -x -C "$here/sides/$version" -f "$here/sides/$version.tar"
done
round=1
while [ "$round" -le "$1" ]; do
  echo "round $round"
  for version in $versions; do
    HOME="$here/home" bun "$here/replay.ts" main "$version" "$2" "$3" "$4"
  done
  round=$((round + 1))
done
