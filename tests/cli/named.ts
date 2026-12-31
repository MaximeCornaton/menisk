import { NAMED_TIMES } from "./named-mark.ts";
import { namedBy } from "./naming.ts";

/**
 * Loaded before the program: the system names the program the first `NAMED_TIMES` times it is asked, then fails to,
 * this time and not for good, as a read of `/proc` that finds no file descriptor left. Every other process is named.
 */
const times = Number(process.env[NAMED_TIMES]);
let asked = 0;
await namedBy((system) => (pid) => {
  if (pid === process.pid && asked++ >= times) return undefined;
  return system.startOf(pid);
});
