import { openReading, type QueueReading } from "../adapters/queue-store.ts";
import { lookOnce } from "../app/look-once.ts";
import type { Act } from "../domain/acts.ts";
import type { Past } from "../domain/estimate.ts";
import type { JobHolders } from "../domain/processes.ts";
import { meniskFile } from "./menisk-file.ts";
import { processConnections } from "./process-acts.ts";

/** What only looks at the queue reads it with: the hook, its refusal and `explain`. It creates nothing. */
const look = <T>(act: Act, read: (reading: QueueReading) => T): T =>
  lookOnce(() => openReading(meniskFile("queue.db"), processConnections, "try again"), act, read);

/** What the past runs of a task, and of commands of its kind, taught, within the budget of `act`. */
export const pastRuns =
  (act: Act) =>
  (task: string): Past =>
    look(act, (reading) => reading.past(task));

/** What holds the place of a running job, within the budget of `act`. */
export const jobHolders =
  (act: Act) =>
  (id: number): JobHolders | undefined =>
    look(act, (reading) => reading.holdersOf(id));
