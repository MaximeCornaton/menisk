#!/bin/sh
# Builds what the benchmark measures into one folder: setup.sh <folder>
set -eu
mkdir -p "$1"
bun install --frozen-lockfile
bun run build --outfile "$1/menisk"
