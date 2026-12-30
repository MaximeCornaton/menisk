import { clock } from "../adapters/clock.ts";
import type { Act } from "../domain/acts.ts";
import type { Remembered, StoredQueue } from "../domain/stored-queue.ts";
import { notRecorded } from "./not-recorded.ts";
import { performed } from "./while-busy.ts";

/**
 * After the transaction that decided or ended the job, never inside it: the history is what the queue
 * knows least of itself, and when it cannot be written (a full disk) the queue says so and nothing else
 * changes. The write is one act of its own on `act`, run as the table says (the retry, when the act yields, is inside
 * the swallow of what it cannot write, and never around the write of what ended the job).
 */
export async function rememberIn(
  act: Act,
  store: Pick<StoredQueue, "writeAct" | "history">,
  job: Remembered,
  say: (text: string) => void,
): Promise<void> {
  try {
    await performed(act, (attempt) =>
      store.writeAct(attempt, () => store.history.remember(job, clock.now().wall)),
    );
  } catch (error) {
    say(notRecorded(error, " in its history"));
  }
}
