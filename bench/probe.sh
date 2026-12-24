#!/bin/sh
# What the runner is and whether the pieces of the benchmark work on it: probe.sh <job> <menisk>
set -eu
job=$1
menisk=$2
uname -sr
if command -v lscpu >/dev/null; then lscpu | grep -E "^(CPU\(s\)|Core|Thread|Model name)"; fi
if command -v free >/dev/null; then free -m; swapon --show; fi
HOME=$(mktemp -d) MENISK_NO_UPDATE_CHECK=1 "$menisk" status
for cpu in 300 3000; do
  start=$(date +%s%N); "$job" 16 "$cpu" 1; end=$(date +%s%N)
  echo "job of $cpu million rounds: $(( (end - start) / 1000000 )) ms"
done
start=$(date +%s%N); "$job" 4096 0 1; end=$(date +%s%N)
echo "job of 4 GiB and no rounds: $(( (end - start) / 1000000 )) ms"
parallel --version | head -1
rc=0; parallel --semaphore --fg --id probe --jobs 2 --memfree 1G -- false || rc=$?
echo "sem exit status of a failing command: $rc"
start=$(date +%s); parallel --semaphore --fg --id probe2 --jobs 2 --memfree 900G -- true &
pid=$!; sleep 5
if kill -0 "$pid" 2>/dev/null; then echo "sem honours --memfree: waits"; kill "$pid"; else echo "sem ignores --memfree"; fi
