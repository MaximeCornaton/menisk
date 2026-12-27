#!/bin/sh
# Runs the benchmark in a memory limit below the machine's: a crowded run then has its jobs killed, never the runner
# that measures them. Menisk reads that limit as the size of its machine.
# limited.sh <command...>
set -eu
# What the runner itself holds when nothing runs.
RUNNER_RESERVE_KIB=$((2 * 1024 * 1024))
total=$(awk '/^MemTotal:/ { print $2 }' /proc/meminfo)
limit=$((total - RUNNER_RESERVE_KIB))
# A scope that stopped at its first kill would end the whole run. The commands keep the environment of the job, the one
# they pass alone in; sudo sets HOME and PATH again, so they are given back.
exec sudo --preserve-env systemd-run --scope --quiet -p "MemoryMax=${limit}K" -p OOMPolicy=continue \
  --uid="$(id -u)" --gid="$(id -g)" -- \
  env HOME="$HOME" PATH="$PATH" "$@"
