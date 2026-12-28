import { mock } from "bun:test";
import { join } from "node:path";
import { Unsupported } from "../../src/adapters/no-answer.ts";

/** Loaded before the program: the system it asks cannot tell what it allows, as Linux without cgroup v2. */
const cannot = () => {
  throw new Unsupported("this Linux has no cgroup v2, so the limits of a container are unknown");
};
mock.module(join(import.meta.dir, "..", "..", "src", "adapters", "machine.ts"), () => ({
  readMachine: cannot,
  readLimits: cannot,
  readFacts: cannot,
  machineOf: cannot,
  budgetOf: cannot,
  readCeiling: cannot,
  readPressure: cannot,
}));
