import { getPriority, setPriority } from "node:os";

/**
 * How far below the screen a command runs, on the scale of `nice` (the higher, the lower): the same number on every
 * system, which is a level of the priority of the process that starts the command, never an amount added to it.
 */
export const BELOW_SCREEN = 10;

/** What reads and sets the priority of this very process, on the scale of `nice`: `node:os`, or a stand-in in a test. */
export interface Priorities {
  get(): number;
  set(priority: number): void;
}

export const ownPriorities: Priorities = { get: getPriority, set: setPriority };

/**
 * The one rule of priority, the same on every system: this process lowers its own priority to `level`, right before
 * it spawns, and what it starts inherits it, from its first instruction (no `nice` in front of the command, which
 * would hide a program that is missing behind its own status). A plain function: it owns no state, and the
 * `Priorities` port is given. It never raises: a process already lower (a higher number) keeps its own. A priority
 * that this user may not change is left as it is: the command still runs. The wrapper stays below the screen for its
 * life. Gives what `spawn` gives.
 */
export function lowerSelfThenSpawn<Started>(
  level: number,
  priorities: Priorities,
  spawn: () => Started,
): Started {
  try {
    if (priorities.get() < level) priorities.set(level);
  } catch {
    // Not ours to change.
  }
  return spawn();
}
