import { mock } from "bun:test";
import { join } from "node:path";
import { BYTES_PER_GB } from "../../src/domain/units.ts";

/**
 * Loaded before a program (`--preload`): the machine is as short of memory as `TOLD_PRESSURE` says, or does not tell,
 * and one process of no queue, a `node` of a pid no process has, holds 19.5 GB. No other holds anything.
 */
const ORPHAN = 2_000_000_001;
const file = join(import.meta.dir, "..", "..", "src", "adapters", "system.ts");
const { system } = await import(file);
const { NoAnswer } = await import(join(file, "..", "no-answer.ts"));
mock.module(file, () => ({
  system: {
    ...system,
    pressure: () => {
      const told = process.env.TOLD_PRESSURE;
      if (told === "unknown") throw new NoAnswer("the memory pressure is not told");
      return told;
    },
    pids: () => [...system.pids(), ORPHAN],
    ownMemoryOf: (pid: number) =>
      pid === ORPHAN ? { kind: "told", bytes: 19.5 * BYTES_PER_GB } : { kind: "ended" },
    pathOf: (pid: number) => (pid === ORPHAN ? "/opt/homebrew/bin/node" : system.pathOf(pid)),
  },
}));
