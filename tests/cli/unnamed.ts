import { RefusedFact } from "../../src/adapters/no-answer.ts";
import { namedBy } from "./naming.ts";

/**
 * Loaded before the program: the system it asks names no process, for good, as a Linux whose boot id is refused or is
 * not there. The rest of the machine is the real one.
 */
await namedBy((system) => (pid) => {
  // A process that has ended needs no name, and reads as ended.
  if (system.parentOf(pid) === undefined) return undefined;
  throw new RefusedFact("Linux does not tell its boot (EACCES)");
});
