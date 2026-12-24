import { NoAnswer, Unusable } from "../adapters/no-answer.ts";
import { nextPoll } from "./next-poll.ts";
import { notRecorded } from "./not-recorded.ts";
import type { Waiting } from "./wait-for-turn.ts";
import { blocking } from "./while-busy.ts";

/**
 * Takes the row of a job out of the queue, the one act by which a job that lives leaves it: a command beside the queue
 * has no row, and one left as waiting would hold back those behind it for as long as its `menisk run` lives. Asked
 * again at each poll, until it is done or `over` settles: the sweep frees the row of a process that has ended.
 */
export async function leaveQueue(
  { store, acts, say }: Pick<Waiting, "store" | "acts" | "say">,
  id: number,
  over: Promise<unknown>,
): Promise<void> {
  const ended = Promise.allSettled([over]);
  do {
    try {
      acts.run("leave", (act) =>
        blocking(act, (attempt) => store.writeAct(attempt, () => store.remove(id))),
      );
      return;
    } catch (error) {
      // No answer yet: asked again. Anything else will not get better.
      if (!(error instanceof NoAnswer || error instanceof Unusable)) {
        say(notRecorded(error));
        return;
      }
    }
  } while (!(await nextPoll(ended)));
}
