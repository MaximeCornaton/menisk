#!/bin/sh
# Runs the benchmark in a memory limit below the machine's: a crowded run then has its jobs killed, never the runner
# that measures them. Menisk reads that limit as the size of its machine. limited.sh <command...>
set -eu
# What the runner itself holds when nothing runs.
RUNNER_RESERVE_KIB=$((2 * 1024 * 1024))
total=$(awk '/^MemTotal:/ { print $2 }' /proc/meminfo)
limit=$((total - RUNNER_RESERVE_KIB))
# A scope that stopped at its first kill would end the whole run.
exec sudo systemd-run --scope --quiet -p "MemoryMax=${limit}K" -p OOMPolicy=continue \
  --uid="$(id -u)" --gid="$(id -g)" -- \
  env HOME="$HOME" PATH="$PATH" "$@" --memory "$(awk "BEGIN { print $limit / 1048576 }")"
