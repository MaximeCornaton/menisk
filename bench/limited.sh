#!/bin/sh
# Runs the benchmark in a memory limit below the machine's: a crowded run then has its jobs killed, never the runner
# that measures them. Menisk reads that limit as the size of its machine.
# macOS has no such limit to set: the command runs as it is there.
# limited.sh <command...>
set -eu
[ "$(uname)" = Linux ] || exec "$@"
# What the runner itself holds when nothing runs.
RUNNER_RESERVE_KIB=$((2 * 1024 * 1024))
total=$(awk '/^MemTotal:/ { print $2 }' /proc/meminfo)
limit=$((total - RUNNER_RESERVE_KIB))
[ "${LIMIT_GIB:-none}" = none ] || limit=$((LIMIT_GIB * 1024 * 1024))
# The commands keep the environment of the job, the one they pass alone in. sudo drops it, whatever it is asked.
kept=$(mktemp)
export -p >"$kept"
# A scope that stopped at its first kill would end the whole run.
exec sudo systemd-run --scope --quiet -p "MemoryMax=${limit}K" -p OOMPolicy=continue \
  --uid="$(id -u)" --gid="$(id -g)" -- \
  sh -c '. "$0"; exec "$@"' "$kept" "$@"
