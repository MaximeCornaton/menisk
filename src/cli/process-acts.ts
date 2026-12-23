import { clock } from "../adapters/clock.ts";
import { Connections } from "../adapters/connections.ts";
import { ACT_WAITS, Acts } from "../domain/acts.ts";

/**
 * The connections of this process: every command that opens the queue or the usage index does it through them, so
 * that a file has one connection per process (see `Connections`).
 */
export const processConnections = new Connections();

/** The acts of this process: the table of waits of the program, run on the real clock. The one place that makes them. */
export function processActs(): Acts {
  return new Acts({ table: ACT_WAITS, clock });
}
