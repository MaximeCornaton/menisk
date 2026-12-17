import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseRollup, parseStat } from "../../src/adapters/linux/parse.ts";
import { system } from "../../src/adapters/system.ts";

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
