import { clock } from "../adapters/clock.ts";
import { readMachine } from "../adapters/machine.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import type { QueueStore, Remembered } from "../adapters/queue-store.ts";
import { within } from "../adapters/within.ts";
import type { Acts, RecordedName } from "../domain/acts.ts";
import type { Place } from "../domain/decide.ts";
import type { Machine } from "../domain/queue.ts";
import type { Arrival } from "./arrival.ts";
import type { Content } from "./content-reader.ts";
import { type Inside, type Polled, poll, type Started } from "./poll.ts";
import { rememberIn } from "./remember.ts";
import { blocking } from "./while-busy.ts";

export const POLL = 2000;
/** Said when the files changed between a pass found for them and the answer. */
export const CHANGED = "the files changed since the pass was found, so it is for other files";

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

/** Waits until the job may run, or until another run of its check has passed. */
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
        store.readAct(attempt, () => store.hasPassed(key, clock.now().wall)),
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
