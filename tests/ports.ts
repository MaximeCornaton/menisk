import { posixEnd } from "../src/adapters/posix/end.ts";
import type { StopPort } from "../src/adapters/processes.ts";
import { system } from "../src/adapters/system.ts";
import type { ProcessLook, System } from "../src/domain/system.ts";

/**
 * A port of the processes for a test: each look is the real one of this system, but for the answers that the test
 * changes. What a look answers is a plain object, so a test says its own answer and touches no global. Its end
 * reads the start from the same changed look, so that one fake is the identity source of what is found and of
 * what is ended (the real `end` of each system has its own tests).
 */
export function portWith(change: Partial<ProcessLook>): StopPort {
  const look = (): ProcessLook => ({ ...system.look(), ...change });
  return { look, end: posixEnd((pid) => look().startOf(pid)) };
}

/**
 * A port that lists exactly `table` (pid to parent), each process started at `born(pid)`, for the test of a stop;
 * `end` is what an end does there.
 */
export function portOf(
  table: ReadonlyMap<number, number>,
  born: (pid: number) => string,
  end?: System["end"],
): StopPort {
  const { look, end: own } = portWith({
    processes: () => [...table].map(([pid, parent]) => ({ pid, parent })),
    startOf: (pid) => (table.has(pid) ? born(pid) : undefined),
  });
  return { look, end: end ?? own };
}
