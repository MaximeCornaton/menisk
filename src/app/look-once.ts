import type { QueueReading } from "../adapters/queue-store.ts";
import type { Act } from "../domain/acts.ts";
import { blocking } from "./while-busy.ts";

/**
 * One read, for who only looks: a reading of the queue is opened for it and closed after it, so that the file is held
 * for no longer. No file reads as an empty queue, as on a new machine where nothing has run yet, and so does a file
 * with no table of what is asked: the first `menisk run` makes them. The wait for a writer is the one of `act`.
 */
export function lookOnce<T>(
  open: () => QueueReading,
  act: Act,
  read: (reading: QueueReading) => T,
): T {
  const reading = open();
  try {
    return blocking(act, (attempt) => reading.readAct(attempt, () => read(reading)));
  } finally {
    reading.close();
  }
}
