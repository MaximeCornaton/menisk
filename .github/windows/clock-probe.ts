// What the creation times of a parent and of a child that starts at once look like on this Windows: the
// tick of the clock decides whether a child may carry the very time of its parent. Prints; asserts nothing.
import { processes, startTimes } from "../../src/adapters/processes.ts";

const chains = Array.from({ length: 60 }, () =>
  Bun.spawn(["cmd", "/c", "cmd /c ping -n 4 127.0.0.1 > nul"], { stdout: "ignore" }),
);
await Bun.sleep(1500);
const all = processes();
const born = startTimes(all.map((one) => one.pid));
const deltas: bigint[] = [];
for (const outer of chains) {
  for (const inner of all.filter((one) => one.parent === outer.pid)) {
    const parent = born.get(outer.pid);
    const child = born.get(inner.pid);
    if (parent !== undefined && child !== undefined) deltas.push(BigInt(child) - BigInt(parent));
  }
}
deltas.sort((a, b) => Number(a - b));
const ms = (ticks: bigint) => Number(ticks) / 10_000;
const equal = deltas.filter((delta) => delta === 0n).length;
const negative = deltas.filter((delta) => delta < 0n).length;
console.log(
  `${deltas.length} parent and child pairs: ${equal} with the same creation time, ${negative} with a child before its parent; the child starts ${ms(deltas[0] ?? 0n)} to ${ms(deltas.at(-1) ?? 0n)} ms after its parent (median ${ms(deltas[Math.floor(deltas.length / 2)] ?? 0n)} ms)`,
);
for (const chain of chains) chain.kill();
