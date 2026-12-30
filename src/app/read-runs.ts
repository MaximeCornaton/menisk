import type { Act } from "../domain/acts.ts";
import type { Past } from "../domain/estimate.ts";
import type { QueueReading } from "../domain/stored-queue.ts";
import { blocking } from "./while-busy.ts";

/**
 * The last runs of a task, for who only looks: a reading of the queue is opened for the read and closed after it, so
 * that the file is held for no longer. No file is no history, as on a new machine where nothing has run yet, and so is
 * a file with no `run` table yet. The wait for a writer is the one of `act`.
 */
export function readRuns(
  open: () => Pick<QueueReading, "readAct" | "runs" | "close">,
  act: Act,
  task: string,
): Past {
  const reading = open();
  try {
    return blocking(act, (attempt) => reading.readAct(attempt, () => reading.runs.past(task)));
  } finally {
    reading.close();
  }
}
