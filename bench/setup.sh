#!/bin/sh
# The program of the branch it runs on, then `menisk-next`, that of the commit under test.
# Builds what the benchmark measures into one folder: setup.sh <folder>
set -eu
mkdir -p "$1"
bun install --frozen-lockfile
bun run build --outfile "$1/menisk"
git worktree add --detach "$1/next" "$NEXT_COMMIT"
(cd "$1/next" && bun install --frozen-lockfile && bun run build --outfile "$1/menisk-next")
