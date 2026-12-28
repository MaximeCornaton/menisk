#!/bin/sh
# Builds what is compared into one folder: Menisk as it is on this branch, the last release, and the first form of the
# correction, whose looks followed their cost alone. variants.sh <folder>
set -eu
folder=$1
RELEASE=v0.13.1
FIRST=11361f8796e59365bfad6e702c6bbb20c0298d68
# sources <what to fetch> <commit or tag>
sources() {
  copied=$(mktemp -d) &&
    git fetch -q --depth 1 origin $1 &&
    git archive "$2" | tar -x -C "$copied" &&
    cd "$copied" &&
    bun install --frozen-lockfile
}
build() { bun run build --outfile "$folder/$1"; }

sh bench/setup.sh "$folder"
(sources "tag $RELEASE" "$RELEASE" && build menisk-release)
(sources "$FIRST" "$FIRST" && build menisk-first)
