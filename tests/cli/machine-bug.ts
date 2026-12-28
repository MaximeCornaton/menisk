import { mock } from "bun:test";
import { join } from "node:path";

/** Loaded before the program: what it asks the system breaks as a bug does, with an error no person is told of. */
const breaks = () => {
  throw new Error("a bug in the program");
};
mock.module(join(import.meta.dir, "..", "..", "src", "adapters", "machine.ts"), () => ({
  readMachine: breaks,
  readLimits: breaks,
  readFacts: breaks,
  machineOf: breaks,
  budgetOf: breaks,
  readCeiling: breaks,
  readPressure: breaks,
}));
