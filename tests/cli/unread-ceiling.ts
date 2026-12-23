import { mock } from "bun:test";
import { join } from "node:path";

/** Loaded before the program: the machine is the real one, except that it cannot tell the memory at which it kills. */
const machine = join(import.meta.dir, "..", "..", "src", "adapters", "machine.ts");
const real = await import(machine);
mock.module(machine, () => ({
  ...real,
  readCeiling: () => {
    throw new Error("the ceiling is not told");
  },
}));
