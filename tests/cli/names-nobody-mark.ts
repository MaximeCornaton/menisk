import { mock } from "bun:test";
import { join } from "node:path";

/**
 * Loaded before a `status` of a test machine (`--preload`): it names nobody who holds the memory, whatever the
 * machine the tests run on holds, and asks nothing of it for that.
 */
const NONE: ReadonlyMap<number, number> = new Map();
mock.module(join(import.meta.dir, "..", "..", "src", "app", "memory-holder.ts"), () => ({
  lookForHolder: <V>(read: () => V): V => read(),
  othersUnderPressure: async () => NONE,
  watchOthers: () => ({ look: () => NONE, close: () => {} }),
}));
