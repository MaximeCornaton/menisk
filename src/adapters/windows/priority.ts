import { getPriority, setPriority } from "node:os";
import { BELOW_SCREEN, type BelowScreen } from "../../domain/system.ts";

/** What reads and sets the priority of a process, on the scale of `nice`: `node:os`, or a stand-in in a test. */
export interface Priorities {
  get(pid: number): number;
  set(pid: number, priority: number): void;
}

/**
 * Windows has no `nice` to start a command with: the command starts as it is and is lowered once it has. It is
 * lowered to `BELOW_SCREEN`, never raised: a command that is already lower (a higher number) keeps its own. One that
 * has ended already, or that this user may not change, keeps its own too: it still runs.
 */
export const windowsBelowScreenWith = (priorities: Priorities): BelowScreen => ({
  command: (command) => [...command],
  started(pid) {
    try {
      if (priorities.get(pid) < BELOW_SCREEN) priorities.set(pid, BELOW_SCREEN);
    } catch {
      // Ended already, or not ours to change.
    }
  },
});

export const windowsBelowScreen = windowsBelowScreenWith({ get: getPriority, set: setPriority });
