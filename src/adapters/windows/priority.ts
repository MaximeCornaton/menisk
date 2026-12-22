import { setPriority } from "node:os";
import { BELOW_SCREEN, type BelowScreen } from "../../domain/system.ts";

/**
 * Windows has no `nice` to start a command with: the command starts as it is and its priority is lowered at
 * once. A command that has already ended, or that this user may not change, keeps its own: it still runs.
 */
export const windowsBelowScreen: BelowScreen = {
  command: (command) => [...command],
  started(pid) {
    try {
      setPriority(pid, BELOW_SCREEN);
    } catch {
      // Ended already, or not ours to change.
    }
  },
};
