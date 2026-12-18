// Waits for Windows to give the pid of an ended process to a new one, which is then a cmd that starts a child of
// its own. Starts cmd by waves until one of them has the pid (Windows hands pids out again after a few hundred
// processes), stops the others at once, and keeps the winner and its child alive until the stop file appears.
// Usage: reuse-pid.ts PID READY-FILE STOP-FILE. Writes "winner PID", "held" (a process had the pid already) or "none".
import { existsSync, writeFileSync } from "node:fs";
import { startTimes } from "../../src/adapters/processes.ts";

const [old, ready, stop] = [Number(process.argv[2]), process.argv[3] ?? "", process.argv[4] ?? ""];
const SECONDS = 150;
const COMMAND =
  "ping -n 4 127.0.0.1 > nul & start /b powershell -NoProfile -Command Start-Sleep 604 & ping -n 200 127.0.0.1 > nul";

const kill = async (pids: number[]) => {
  if (pids.length === 0) return;
  await Bun.spawn(["taskkill", "/F", "/T", ...pids.flatMap((pid) => ["/PID", String(pid)])], {
    stdout: "ignore",
    stderr: "ignore",
  }).exited;
};
const waitForStop = async () => {
  while (!existsSync(stop)) await Bun.sleep(500);
};

if (startTimes([old]).has(old)) {
  console.log(`pid ${old} is already held by another process`);
  writeFileSync(ready, "held");
  await waitForStop();
  process.exit(0);
}

const started = Date.now();
let spawned = 0;
while (Date.now() - started < SECONDS * 1000) {
  // Each cmd is stopped as soon as it is started (before its first ping ends, so it has no child yet): a few hundred
  // starts and ends a second, which is what it takes for Windows to come round to the old pid.
  const wave = Array.from({ length: 64 }, () => Bun.spawn(["cmd", "/c", COMMAND], { stdout: "ignore", stderr: "ignore" }));
  spawned += wave.length;
  const winner = wave.find((child) => child.pid === old);
  const others = wave.filter((child) => child !== winner);
  for (const child of others) child.kill();
  await Promise.all(others.map((child) => child.exited));
  if (winner) {
    console.log(`pid ${old} given again after ${spawned} processes, ${Date.now() - started} ms`);
    writeFileSync(ready, `winner ${winner.pid}`);
    await waitForStop();
    await kill([winner.pid]);
    process.exit(0);
  }
}
console.log(`pid ${old} was not given again within ${SECONDS} s and ${spawned} processes`);
writeFileSync(ready, "none");
