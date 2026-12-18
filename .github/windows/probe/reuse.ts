// How soon does this Windows give the pid of an ended process to a new one? Prints; asserts nothing.
const seen = new Map<number, number>();
const distances: number[] = [];
const started = Date.now();
let n = 0;
async function one() {
  const child = Bun.spawn(["cmd", "/c", "exit"], { stdout: "ignore", stderr: "ignore" });
  n++;
  const at = seen.get(child.pid);
  if (at !== undefined) distances.push(n - at);
  seen.set(child.pid, n);
  await child.exited;
}
for (let round = 0; round < 400; round++) {
  await Promise.all(Array.from({ length: 16 }, one));
  if (Date.now() - started > 90_000) break;
}
distances.sort((a, b) => a - b);
const pick = (q: number) => distances[Math.floor(distances.length * q)] ?? 0;
console.log(
  `${n} processes in ${Date.now() - started} ms, ${seen.size} distinct pids, ${distances.length} reuses; distance (in processes created since): min ${distances[0]}, median ${pick(0.5)}, p90 ${pick(0.9)}, max ${distances.at(-1)}`,
);
console.log(`pid range ${Math.min(...seen.keys())} to ${Math.max(...seen.keys())}`);
