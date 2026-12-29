import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseRollup, parseStat } from "../../src/adapters/linux/parse.ts";
import { sessionCalls } from "../../src/adapters/linux/session.ts";
import { askedPlace } from "../../src/adapters/posix/session-calls.ts";
import { system } from "../../src/adapters/system.ts";
import { BYTES_PER_GB } from "../../src/domain/units.ts";
import { costRatio } from "../cost.ts";

const linux = process.platform === "linux";

/** How many times longer the memory of a process may take to tell than the system takes to hand over its rollup. */
const MOST_TIMES_THE_ROLLUP = 4;

/** What telling the memory of a process costs, as a multiple of the one read it needs. */
const costOfMemory = (pid: number) =>
  costRatio(
    () => readFileSync(`/proc/${pid}/smaps_rollup`, "utf8"),
    () => system.memoryOf(pid),
    MOST_TIMES_THE_ROLLUP,
  );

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
  expect(costOfMemory(process.pid)).toBeLessThan(MOST_TIMES_THE_ROLLUP);
  const rollup = parseRollup(readFileSync("/proc/self/smaps_rollup", "utf8"));
  expect(rollup).toBeGreaterThan(10 * 1024 ** 2);
});

test.if(linux)("the calls of the C library place this process as its stat does", () => {
  const stat = parseStat(readFileSync("/proc/self/stat", "utf8"));
  if (!stat) throw new Error("this process has a stat");
  expect(askedPlace(sessionCalls, process.pid, process.ppid)).toEqual({
    session: stat.session,
    group: stat.group,
    parent: process.ppid,
  });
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
    const all = performance.now();
    const own = system.pids().map((pid) => system.ownMemoryOf(pid));
    console.log(`ownMemoryOf(${own.length} processes): ${(performance.now() - all).toFixed(3)} ms`);
    expect(system.ownMemoryOf(holder.pid).kind).toBe("told");
    const memory = system.memoryOf(holder.pid);
    if (memory.kind !== "told") throw new Error("the system does not tell of the holder");
    expect(memory.bytes).toBeGreaterThan(1.9 * BYTES_PER_GB);
    expect(costOfMemory(holder.pid)).toBeLessThan(MOST_TIMES_THE_ROLLUP);
  } finally {
    holder.kill("SIGKILL");
  }
});
