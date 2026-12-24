import { clock } from "../adapters/clock.ts";
import { readMachine } from "../adapters/machine.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import type { JobFacts, QueueStore, Remembered } from "../adapters/queue-store.ts";
import { within } from "../adapters/within.ts";
import type { Acts, RecordedName } from "../domain/acts.ts";
import type { Reading } from "../domain/awake.ts";
import type { Place } from "../domain/decide.ts";
import type { Machine } from "../domain/queue.ts";
import type { Content, ContentReader } from "./content-reader.ts";
import { type Inside, type Polled, poll, type Started } from "./poll.ts";
import { rememberIn } from "./remember.ts";
import { blocking } from "./while-busy.ts";

export const POLL = 2000;
/** Said when the files changed between a pass found for them and the answer. */
export const CHANGED = "the files changed since the pass was found, so it is for other files";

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
  /** The job this one was started by, if any. */
  parent: number | undefined;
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
  parent: number | undefined;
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

export interface Waiting {
  store: QueueStore;
  /** What makes the acts of this process: a poll, the pass that is kept. */
  acts: Acts<RecordedName>;
  /** Settles when this process is asked to stop. */
  stopped: Promise<NodeJS.Signals>;
  say: (text: string) => void;
  /** The words for a place, in the units of whoever reads them. */
  describe: (place: Place) => string;
}

/**
 * `inside` runs in the place of its parent, and has none of its own. A turn says which files it is about: the ones
 * the job arrived with, or the ones it read again before a pass answered. It proves and keeps its pass for those.
 * Undefined when they cannot be told.
 */
export type Turn =
  | ((Started | Inside) & { content: Content | undefined })
  | { outcome: "passed"; content: Content }
  | { outcome: "stopped" };

/**
 * What one turn of the wait ends on: what a poll found, or what the confirmation of a pass says. `changed` arrives
 * anew, at the next poll, on files that are not the ones the pass was found for. `again` arrives anew at once, for a
 * pass that cannot answer and a job that must run. `unanswered` waits for a machine or a database that answers.
 */
type Step =
  | Exclude<Polled, { outcome: "passed" }>
  | { outcome: "confirmed"; kept: Remembered; content: Content }
  | { outcome: "again" }
  | { outcome: "changed"; reason: string }
  | { outcome: "unanswered"; reason: string };

/** Waits until the job may run, or until its check has passed somewhere else. */
export async function waitForTurn(
  arrival: Arrival,
  waiting: Waiting,
  read: () => Machine = readMachine,
): Promise<Turn> {
  const { store, acts, stopped, say, describe } = waiting;
  const stopRequest = stopped.then(() => true);
  let id: number | undefined;
  let said: Step["outcome"] | undefined;
  // The files this job is about: the one home of its key, for its row, its pass and its turn.
  let content = arrival.content;
  for (;;) {
    const step = await orUnanswered(async () => {
      const key = content?.key ?? null;
      const asking = { store, arrival, id, key, read, describe };
      const arrived = await acts.run("runPoll", (act) => poll(act, asking));
      return arrived.outcome === "passed" ? confirm(arrived.kept) : arrived;
    });
    if (step.outcome === "confirmed") return { outcome: "passed", content: step.content };
    if (step.outcome === "started" || step.outcome === "inside") return { ...step, content };
    if (step.outcome === "again") {
      // A job always answers a stop, whatever it reads again.
      if (await within(0, stopRequest)) return { outcome: "stopped" };
      continue;
    }

    if (step.outcome === "queued") id = step.id;
    if (step.outcome !== said) say(step.reason);
    said = step.outcome;
    // Its place in the queue needs no care: it leaves with this process.
    if (await within(POLL, stopRequest)) return { outcome: "stopped" };
  }

  /**
   * A pass answers for the files as they are now, not as they were when it was found: they may have been edited
   * since, during a wait of minutes or a read of a second. Read again, and answered only if they are the same and
   * the pass is still kept. Otherwise the job arrives again: on other files, told once and after a poll, which a stop
   * ends; or on files that cannot be told, where it runs. Never a pass for files nobody checked.
   */
  async function confirm(kept: Remembered): Promise<Step> {
    const before = content;
    content = await arrival.readContent();
    if (content === undefined) return { outcome: "again" };
    if (content.key !== before?.key) return { outcome: "changed", reason: CHANGED };
    const read = content;
    const { key } = read;
    // The pass that is kept and its history are one act: the history is written only for a pass that answers.
    return acts.run("pass", async (act): Promise<Step> => {
      const stillKept = blocking(act, (attempt) =>
        store.writeAct(attempt, () => store.hasPassed(key, clock.now().wall)),
      );
      if (!stillKept) return { outcome: "again" };
      await rememberIn(act, store, kept, say);
      return { outcome: "confirmed", kept, content: read };
    });
  }
}

async function orUnanswered(ask: () => Promise<Step>): Promise<Step> {
  try {
    return await ask();
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    return { outcome: "unanswered", reason: `${error.message}, trying again` };
  }
}
