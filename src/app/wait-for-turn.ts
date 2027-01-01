import { clock } from "../adapters/clock.ts";
import { readSensed, type Sensed } from "../adapters/machine.ts";
import { isForGood, NoAnswer } from "../adapters/no-answer.ts";
import type { Acts, RecordedName } from "../domain/acts.ts";
import type { Reading } from "../domain/awake.ts";
import type { Place } from "../domain/decide.ts";
import type { PlaceBeside } from "../domain/place-beside.ts";
import type { ProcessIdentity } from "../domain/processes.ts";
import type { Remembered, StoredQueue } from "../domain/stored-queue.ts";
import type { Arrival } from "./arrival.ts";
import { type Beside, type Inside, orBeside, type Stopped } from "./beside.ts";
import type { Content } from "./content-reader.ts";
import { pausesUntil } from "./next-poll.ts";
import { type Polled, type PollStore, poll, type Started } from "./poll.ts";
import { rememberIn } from "./remember.ts";
import { blocking } from "./while-busy.ts";

/** Said when the files changed between a pass found for them and the answer. */
export const CHANGED = "the files changed since the pass was found, so it is for other files";

export interface Waiting {
  store: PollStore & Pick<StoredQueue, "history">;
  /** What makes the acts of this process: a poll, the pass that is kept. */
  acts: Acts<RecordedName>;
  /** Settles when this process is asked to stop. */
  stopped: Promise<NodeJS.Signals>;
  say: (text: string) => void;
  /** The words for a place, in the units of whoever reads them. */
  describe: (place: Place) => string;
  /** The words for an asked cost that a run showed too low, and what is booked for it, in GB. */
  describeOverruled: (asked: number, booked: number) => string;
  /** Where a job waits when the queue cannot be used. */
  placeBeside: PlaceBeside;
}

/**
 * A turn that runs says which files it is about: the ones the job arrived with, or the ones it read again before a
 * pass answered. It proves and keeps its pass for those. Undefined when they cannot be told. A job that goes beside
 * the queue after it waited in it says the run whose row it has to take out.
 */
export type Turn =
  | ((Started | Inside) & { content: Content | undefined })
  | { outcome: "passed"; content: Content }
  | (Beside & { queuedAs: ProcessIdentity | undefined })
  | Stopped;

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

/** Waits until the job may run, in the queue or beside it, or until another run of its check has passed. */
export async function waitForTurn(
  arrival: Arrival,
  waiting: Waiting,
  read: () => Sensed = readSensed,
): Promise<Turn> {
  const { store, acts, stopped, say, describe, describeOverruled } = waiting;
  const pauses = pausesUntil(stopped);
  /** Whether the queue was told to keep a row for this job. */
  let hasRow = false;
  let said: Step["outcome"] | undefined;
  /** What this job has seen of a turn nobody takes (`vacantSince`): kept by this wait, and written nowhere. */
  let vacantSince: Reading | undefined;
  // The files this job is about: the one home of its key, for its row, its pass and its turn.
  let content = arrival.content;
  for (;;) {
    const asked = await orBeside(
      arrival.parent,
      () =>
        orUnanswered(async () => {
          const key = content?.key ?? null;
          const asking = { store, arrival, key, read, describe, vacantSince };
          const arrived = acts.run("runPoll", (act) => poll(act, asking));
          const { booked } = arrived;
          if (booked?.overruled !== undefined)
            say(describeOverruled(booked.overruled, booked.cost));
          return arrived.outcome === "passed" ? confirm(arrived.kept) : arrived;
        }),
      {
        placeBeside: waiting.placeBeside,
        pauses,
        // Its row holds its name.
        named: () => true,
        // What was said of the queue is over once something else is: its next line is said again.
        say: (text) => {
          said = undefined;
          say(text);
        },
      },
    );
    if (asked.outcome === "beside") return { ...asked, queuedAs: hasRow ? arrival.job : undefined };
    if (asked.outcome === "inside") return { ...asked, content };
    if (asked.outcome === "stopped") return asked;
    const step = asked.answer;
    vacantSince = step.outcome === "queued" ? step.vacantSince : undefined;
    if (step.outcome === "confirmed") return { outcome: "passed", content: step.content };
    if (step.outcome === "started" || step.outcome === "inside") return { ...step, content };
    if (step.outcome === "again") {
      // A job always answers a stop, whatever it reads again.
      if (await pauses.now()) return { outcome: "stopped" };
      continue;
    }

    if (step.outcome === "queued") hasRow = true;
    if (step.outcome !== said) say(step.reason);
    said = step.outcome;
    // Its place in the queue needs no care: it leaves with this process.
    const place = step.outcome === "queued" ? step.place : undefined;
    if (await pauses.poll(place)) return { outcome: "stopped" };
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
        store.readAct(attempt, () => store.passes.hasPassed(key, clock.now().wall)),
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
    if (isForGood(error) || !(error instanceof NoAnswer)) throw error;
    return { outcome: "unanswered", reason: `${error.message}, trying again` };
  }
}
