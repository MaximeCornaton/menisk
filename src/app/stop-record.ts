import type { QueueStore } from "../adapters/queue-store.ts";
import type { Acts, RecordedName } from "../domain/acts.ts";
import type { StopRecord } from "../domain/stop-record.ts";
import { blocking } from "./while-busy.ts";

/**
 * The record of the stop of a job with a place: its row in the queue (see `QueueStore.keepStop`). It takes the queue
 * only when it is free and never throws, since a stop neither waits for its record nor fails for it.
 */
export function stopRecordOf(store: QueueStore, acts: Acts<RecordedName>, id: number): StopRecord {
  return {
    keep: (stop) => {
      try {
        acts.run("stopRecord", (act) =>
          blocking(act, (attempt) => store.writeAct(attempt, () => store.keepStop(id, stop))),
        );
        return true;
      } catch {
        return false;
      }
    },
  };
}

/**
 * The record of the step a sweep makes, inside its own transaction: a write that fails fails that transaction, and
 * the sweep then signals nothing.
 */
export function sweptRecordOf(store: QueueStore, id: number): StopRecord {
  return {
    keep: (stop) => {
      store.keepStop(id, stop);
      return true;
    },
  };
}
