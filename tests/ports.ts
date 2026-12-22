import { system } from "../src/adapters/system.ts";
import type { ProcessLook, System } from "../src/domain/system.ts";

/**
 * A port of the processes for a test: each look is the real one of this system, but for the answers that the test
 * changes. What a look answers is a plain object, so a test says its own answer and touches no global.
 */
export function portWith(change: Partial<ProcessLook>): Pick<System, "look"> {
  return { look: () => ({ ...system.look(), ...change }) };
}

/** A port that lists exactly `table` (pid to parent), each process started at `BORN(pid)`, for the test of a stop. */
export function portOf(table: ReadonlyMap<number, number>, born: (pid: number) => string) {
  return portWith({
    processes: () => [...table].map(([pid, parent]) => ({ pid, parent })),
    startOf: (pid) => (table.has(pid) ? born(pid) : undefined),
  });
}
