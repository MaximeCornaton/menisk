import type { Acts, RecordedName } from "../domain/acts.ts";
import type { ProcessIdentity } from "../domain/processes.ts";
import type { StopRecord } from "../domain/stop-record.ts";
import type { StoredQueue } from "../domain/stored-queue.ts";
import { blocking } from "./while-busy.ts";

/**
 * The record of the stop of a job with a place: its row in the queue (see `Jobs.keepStop`). It takes the queue
 * only when it is free and never throws, since a stop neither waits for its record nor fails for it.
 */
export function stopRecordOf(
  store: Pick<StoredQueue, "writeAct" | "jobs">,
  acts: Acts<RecordedName>,
  run: ProcessIdentity,
): StopRecord {
  return {
    keep: (stop) => {
      try {
        return acts.run("stopRecord", (act) =>
          blocking(act, (attempt) => store.writeAct(attempt, () => store.jobs.keepStop(run, stop))),
        );
      } catch {
        return false;
      }
    },
  };
}
