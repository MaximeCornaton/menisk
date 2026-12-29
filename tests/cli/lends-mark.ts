import { mock } from "bun:test";
import { join } from "node:path";
import { system } from "../../src/adapters/system.ts";

/**
 * Loaded before a program (`--preload`): its system lends memory, or kills what it cannot give, as `LENDS_MEMORY`
 * says, whatever system the tests run on.
 */
const lent = { ...system, lendsMemory: process.env.LENDS_MEMORY === "yes" };
mock.module(join(import.meta.dir, "..", "..", "src", "adapters", "system.ts"), () => ({
  system: lent,
}));
