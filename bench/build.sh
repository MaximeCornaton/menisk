#!/bin/sh
# Builds what the benchmark measures, the release and not the sources of this branch, into one folder: build.sh <folder>
set -eu
RELEASE=v0.14.0
mkdir -p "$1"
sources=$(mktemp -d)
git fetch -q --depth 1 origin tag "$RELEASE"
git archive "$RELEASE" | tar -x -C "$sources"
cd "$sources"
bun install --frozen-lockfile
bun run build --outfile "$1/menisk"
"$1/menisk" --version
