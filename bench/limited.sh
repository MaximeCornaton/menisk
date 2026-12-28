#!/bin/sh
# Runs the benchmark in the 8 GiB that a computer of 16 GB leaves when the rest of the work of a person holds half: what
# is short of memory is then killed or swapped, never the runner that measures it. Menisk reads that limit as the size of
# its machine.
# macOS has no such limit to set: the command runs as it is there.
# limited.sh <command...>
set -eu
[ "$(uname)" = Linux ] || exec "$@"
LIMIT_KIB=$((8 * 1024 * 1024))
# The commands keep the environment of the job, the one they pass alone in. sudo drops it, whatever it is asked.
kept=$(mktemp)
export -p >"$kept"
# A scope that stopped at its first kill would end the whole run.
exec sudo systemd-run --scope --quiet -p "MemoryMax=${LIMIT_KIB}K" -p OOMPolicy=continue \
  --uid="$(id -u)" --gid="$(id -g)" -- \
  sh -c '. "$0"; exec "$@"' "$kept" "$@"
