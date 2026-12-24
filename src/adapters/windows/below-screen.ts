import { getPriority, setPriority } from "node:os";
import { BELOW_SCREEN, type BelowScreen } from "../../domain/system.ts";

/** What reads and sets the priority of this very process, on the scale of `nice`: `node:os`, or a stand-in in a test. */
export interface Priorities {
  get(): number;
  set(priority: number): void;
}

/**
 * Windows has no `nice`: this process lowers its own priority to `BELOW_SCREEN`, right before it spawns, and what it
 * starts inherits the class, from its first instruction. It never raises: a process already lower (a higher number)
 * keeps its own. A priority that this user may not change is left as it is: the command still runs. The wrapper
 * stays below the screen for its life.
 */
export function loweringSelf(priorities: Priorities): BelowScreen {
  return {
    start(command, spawn) {
      try {
        if (priorities.get() < BELOW_SCREEN) priorities.set(BELOW_SCREEN);
      } catch {
        // Not ours to change.
      }
      return spawn([...command]);
    },
  };
}

export const windowsBelowScreen = loweringSelf({ get: getPriority, set: setPriority });
