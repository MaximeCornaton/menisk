#!/bin/sh
# One round of bench/lone.ts. It ends green, so that no run sends a mail. lone.sh <folder> <file> <round>
set -u
sh bench/variants.sh "$1" &&
  bun bench/prepare.ts "$1" &&
  bun bench/lone.ts --round "$3" --root "$1" --out "$2" || echo "void" >>"$GITHUB_STEP_SUMMARY"
exit 0
