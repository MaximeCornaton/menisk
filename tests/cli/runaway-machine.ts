import { mock } from "bun:test";
import { join } from "node:path";
import type { WatchOptions } from "../../src/domain/memory-watch.ts";

/** Loaded before the program: any command is above the memory at which this machine kills, and soon a runaway. */
const SRC = join(import.meta.dir, "..", "..", "src");
/** GB: under what any process takes. */
const TINY_CEILING = 1e-6;
/** Milliseconds above it before the command is stopped, in place of the minute of the rule. */
const SOON = 500;

const machine = join(SRC, "adapters", "machine.ts");
const read = await import(machine);
mock.module(machine, () => ({
  ...read,
  readCeiling: () => TINY_CEILING,
  readPressure: () => "warning",
}));

const watch = join(SRC, "domain", "memory-watch.ts");
const rule = await import(watch);
// Taken before the mock: the module itself is replaced by it.
const { memoryWatch } = rule;
mock.module(watch, () => ({
  ...rule,
  memoryWatch: (options: WatchOptions) => memoryWatch({ ...options, sustained: SOON }),
}));
