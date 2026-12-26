#!/bin/sh
# Runs the suite again and again for MINUTES. A run that says nothing for QUIET seconds is stuck: what its processes do
# is written down, and it is ended. One line per run in the summary.
MINUTES=$1 QUIET=$2
out=hang-out; mkdir -p "$out"
end=$(($(date +%s) + MINUTES * 60)); round=0
while [ "$(date +%s)" -lt "$end" ]; do
  round=$((round + 1)); log=$out/run-$round.log; began=$(date +%s)
  bun scripts/test.ts >"$log" 2>&1 & suite=$!
  stuck=no
  while kill -0 "$suite" 2>/dev/null; do
    sleep 5
    if [ $(($(date +%s) - $(stat -f %m "$log"))) -gt "$QUIET" ]; then
      stuck=yes
      ps -axo pid,ppid,stat,%cpu,etime,command | grep -v grep | grep -i 'bun\|menisk\|python\|defunct' | cut -c1-220 >"$out/run-$round.ps"
      for pid in $(pgrep -x bun); do sample "$pid" 2 -file "$out/run-$round.$pid.sample" >/dev/null 2>&1 || true; done
      for pid in $(pgrep -x bun); do lsof -p "$pid" 2>/dev/null | tail -60 >"$out/run-$round.$pid.lsof" || true; done
      pkill -KILL -x bun || true
    fi
  done
  wait "$suite" || true
  line="$(bun --version) round $round stuck=$stuck $(($(date +%s) - began))s $(grep -E '^ *[0-9]+ (pass|fail)$' "$log" | tr '\n' ' ')"
  echo "$line"; echo "$line" >>"$out/summary"
  [ "$stuck" = no ] && gzip -f "$log"
done
exit 0
