#!/bin/sh
# The sensors against readings they do not use, taken at the same time: probe.sh <folder of the readings>
set -u
mkdir -p "$1"
(
  while :; do
    echo "at $(date +%s)"
    sysctl -n kern.memorystatus_vm_pressure_level
    sysctl vm.swapusage vm.page_pageable_internal_count vm.page_purgeable_count hw.pagesize
    top -l 1 -n 0 | grep -E "PhysMem|^VM"
    vm_stat | grep -E "wired|compressor|Anonymous|purgeable|Swap"
    sleep 1
  done
) >"$1/independent.txt" 2>&1 &
sampler=$!
bun bench/probe.ts 9 | tee "$1/sensors.jsonl"
kill "$sampler"
echo "kernel kills in the log of the last 5 minutes:"
sudo log show --last 5m --style compact --predicate 'eventMessage CONTAINS "memorystatus" AND eventMessage CONTAINS[c] "kill"' | tee "$1/kills.txt" | tail -15
ls /Library/Logs/DiagnosticReports | grep -ci jetsam
exit 0
