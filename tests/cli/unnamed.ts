import { mock } from "bun:test";
import { join } from "node:path";
import { RefusedFact } from "../../src/adapters/no-answer.ts";
import { posixContainers } from "../../src/adapters/posix/containers.ts";

/**
 * Loaded before the program: the system it asks names no process, for good, as a Linux whose boot id is refused or is
 * not there. The rest of the machine is the real one.
 */
const file = join(import.meta.dir, "..", "..", "src", "adapters", "system.ts");
const { system } = await import(file);
/** A process that has ended needs no name, and reads as ended. */
const startOf = (pid: number) => {
  if (system.parentOf(pid) === undefined) return undefined;
  throw new RefusedFact("Linux does not tell its boot (EACCES)");
};
const { pids, memoryOf } = system;
const reads = { pids, startOf, memoryOf, placeOf: () => undefined, ofThisBoot: () => true };
mock.module(file, () => ({
  system: { ...system, startOf, containers: posixContainers(reads) },
}));
