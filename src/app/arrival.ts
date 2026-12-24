import { clock } from "../adapters/clock.ts";
import type { JobFacts } from "../adapters/queue-store.ts";
import type { Reading } from "../domain/awake.ts";
import type { JobMark } from "../domain/job-mark.ts";
import type { Content, ContentReader } from "./content-reader.ts";

/** What a job is before it queues: who it is, apart from the files and the instant it entered. */
export type Identity = Omit<JobFacts, "content" | "queuedAt" | "queuedAwake">;

/** The brand of an `Arrival`: only `enterQueue` holds this key, so no other code can make one, by hand or by spread. */
const ENTERED: unique symbol = Symbol("entered");

export interface Arrival {
  readonly [ENTERED]: true;
  /** Its content is the one of the turn, owned by `waitForTurn`, and its weight is decided when it enters. */
  job: Omit<JobFacts, "content">;
  /** GB the caller gives (`--cost`), null when none: it enters the weight of the job, and no row keeps it apart. */
  givenCost: number | null;
  /** Its rule speaks of its wrappers, from the reading that chose it: it enters the weight too, and no row keeps it. */
  ofWrapper: boolean;
  /** The files as they were when the job entered the queue, read just before. */
  content: Content | undefined;
  /** What the variables say of the job this one was started by. */
  parent: JobMark;
  /** Runs even when the same check has passed, or runs now. */
  fresh: boolean;
  /** The files as they are now: read again before a pass answers. */
  readContent: ContentReader;
}

/** What `enterQueue` builds an `Arrival` from. */
export interface Arriving {
  identity: Identity;
  givenCost: number | null;
  ofWrapper: boolean;
  parent: JobMark;
  fresh: boolean;
  readContent: ContentReader;
}

/**
 * Factory of the `Arrival`, the only place one is made. It reads the files first and takes the instant of entry
 * after, so `queued` stays the time in the queue and not the time of the read, and `content` is always what
 * `readContent` answered at that moment: the two cannot disagree. The clock is a port, for a test to place the entry.
 */
export async function enterQueue(
  arriving: Arriving,
  now: () => Reading = () => clock.now(),
): Promise<Arrival> {
  const { identity, givenCost, ofWrapper, parent, fresh, readContent } = arriving;
  const content = await readContent();
  const queued = now();
  const job = { ...identity, queuedAt: queued.wall, queuedAwake: queued.awake };
  return { [ENTERED]: true, job, givenCost, ofWrapper, content, parent, fresh, readContent };
}
