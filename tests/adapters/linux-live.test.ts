import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseRollup, parseStat } from "../../src/adapters/linux/parse.ts";
import { system } from "../../src/adapters/system.ts";
import { BYTES_PER_GB } from "../../src/domain/units.ts";

const linux = process.platform === "linux";

// The parsers on the real files of this machine, and what a poll of the whole tree costs.
test.if(linux)("the real stat of this process says who its parent is", () => {
  const stat = parseStat(readFileSync("/proc/self/stat", "utf8"));
  expect(stat?.parent).toBe(process.ppid);
  expect(system.startOf(process.pid)).toMatch(/^[0-9a-f-]{36}:\d+$/);
});

test.if(linux)("the real rollup of this process, and its cost", () => {
  const rounds = 200;
  const began = performance.now();
  for (let round = 0; round < rounds; round++) system.memoryOf(process.pid);
  const each = (performance.now() - began) / rounds;
  console.log(`memoryOf(one process): ${each.toFixed(3)} ms`);
  expect(each).toBeLessThan(25);
  const rollup = parseRollup(readFileSync("/proc/self/smaps_rollup", "utf8"));
  expect(rollup).toBeGreaterThan(10 * 1024 ** 2);
});

// smaps_rollup walks the page tables of the process: its cost grows with the memory it maps.
test.if(linux)("the real rollup of a process that holds 2 GB, and its cost", async () => {
  const holder = Bun.spawn(
    [
      process.execPath,
      "-e",
      `globalThis.held = Buffer.alloc(${2 * BYTES_PER_GB}, 1); console.log('held'); await Bun.sleep(60_000);`,
    ],
    { stdout: "pipe" },
  );
  try {
    await holder.stdout.getReader().read();
    const rounds = 20;
    const began = performance.now();
    for (let round = 0; round < rounds; round++) system.memoryOf(holder.pid);
    const each = (performance.now() - began) / rounds;
    console.log(`memoryOf(a process of 2 GB): ${each.toFixed(3)} ms`);
    expect(system.memoryOf(holder.pid)).toBeGreaterThan(1.9 * BYTES_PER_GB);
    expect(each).toBeLessThan(250);
  } finally {
    holder.kill("SIGKILL");
  }
});
