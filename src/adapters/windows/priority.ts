import { getPriority, setPriority } from "node:os";
import { BELOW_SCREEN, type BelowScreen } from "../../domain/system.ts";

/** What reads and sets the priority of this very process, on the scale of `nice`: `node:os`, or a stand-in in a test. */
export interface Priorities {
  get(): number;
  set(priority: number): void;
}

/**
 * The `BelowScreen` strategy of Windows, from a factory over the level and the `Priorities` port.
 * Windows has no `nice` to start a command with, and gives a child the priority class of its parent: this process
 * is lowered to the level before the command is created, so that the command and all it starts are below the
 * screen from their first instruction. Never raised: a process that is already lower (a higher number) keeps its
 * own. One that this user may not change keeps its own too: the command still runs. The wrapper stays below the
 * screen for its life.
 */
export const windowsBelowScreenWith = (level: number, priorities: Priorities): BelowScreen => ({
  start(command, spawn) {
    try {
      if (priorities.get() < level) priorities.set(level);
    } catch {
      // Not ours to change.
    }
    return spawn([...command]);
  },
});

/** The priority of this very process, from the system. */
export const ownPriorities: Priorities = { get: getPriority, set: setPriority };

export const windowsBelowScreen = windowsBelowScreenWith(BELOW_SCREEN, ownPriorities);
