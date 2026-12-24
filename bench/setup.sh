#!/bin/sh
# Builds what the benchmark runs into one folder: setup.sh <folder>
set -eu
mkdir -p "$1"
cc -O2 -Wall -Wextra -Werror -o "$1/job" bench/job.c -lpthread
bun install --frozen-lockfile
bun run build --outfile "$1/menisk"
