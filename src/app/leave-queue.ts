import { NoAnswer, Unusable } from "../adapters/no-answer.ts";
import type { ProcessIdentity } from "../domain/processes.ts";
import { nextPoll } from "./next-poll.ts";
import type { Waiting } from "./wait-for-turn.ts";
import { blocking } from "./while-busy.ts";

/**
 * Takes the row of a job out of the queue, the one act by which a job that lives leaves it: a command beside the queue
 * has no row, and one left as waiting would hold back those behind it for as long as its `menisk run` lives. Asked
 * again at each poll, until it is done or `over` settles: the sweep frees the row of a process that has ended.
 */
export async function leaveQueue(
  { store, acts, say }: Pick<Waiting, "store" | "acts" | "say">,
  run: ProcessIdentity,
  over: Promise<unknown>,
): Promise<void> {
  const ended = Promise.allSettled([over]);
  do {
    try {
      acts.run("leave", (act) =>
        blocking(act, (attempt) => store.writeAct(attempt, () => store.jobs.leave(run))),
      );
      return;
    } catch (error) {
      // No answer yet: asked again. Anything else will not get better.
      if (!(error instanceof NoAnswer || error instanceof Unusable)) {
        say(
          `the queue still holds the row of this command: ${error instanceof Error ? error.message : error}`,
        );
        return;
      }
    }
  } while (!(await nextPoll(ended)));
}
