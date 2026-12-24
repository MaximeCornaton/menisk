import type { Reading, Stamp } from "./awake.ts";
import type { StopStep, StopSteps } from "./end-of-place.ts";
import { type ProcessIdentity, type Roster, textOf } from "./processes.ts";

/** What is written down of one stop, whoever makes it: its steps, and every process that its looks found. */
export interface StopState<At extends Stamp = Stamp> extends StopSteps<At> {
  found: readonly ProcessIdentity[];
}

/** Where a stop writes down what it does, for whoever goes on with it if its maker dies. */
export interface StopRecord {
  /** False when it could not be written now, or nothing holds it: it never waits, and never fails the stop. */
  keep(stop: StopState): boolean;
}

/**
 * What a write makes of what is stored: the first ask and the first KILL step stay, and all that was found is held.
 * Undefined when it would change nothing.
 */
export function merged(stored: StopState | undefined, news: StopState): StopState | undefined {
  if (!stored) return news;
  const known = new Set(stored.found.map(textOf));
  const added = news.found.filter((one) => !known.has(textOf(one)));
  const killDue = stored.killDue ?? news.killDue;
  if (added.length === 0 && killDue === stored.killDue) return undefined;
  return { asked: stored.asked, killDue, found: [...stored.found, ...added] };
}

/** What a sweep gives to the one step it makes of a stop. */
export interface StepOrder {
  /** The stop as it was written before this step, undefined when this step begins it. */
  before: StopSteps | undefined;
  /** The step that is due, undefined to write down only what the look finds. */
  step: StopStep | undefined;
  /** What the step is stamped with. */
  at: { now(): Reading };
}

/** One step made of a stop: what it is now, to be written down, and the signal to give once it is. */
export interface MadeStep {
  stop: StopState;
  send(): void;
}

/** The record of a stop that writes none itself: the guard, a job beside the queue or inside another, and a sweep. */
export const NO_RECORD: StopRecord = { keep: () => true };

/**
 * What one stop has written down so far: only what changes it reaches its record (`merged`), and news that was not
 * taken is told again at the next look.
 */
export class StopLog {
  readonly #record: StopRecord;
  readonly #roster: Roster;
  #written: StopState | undefined;

  constructor(record: StopRecord, roster: Roster) {
    this.#record = record;
    this.#roster = roster;
  }

  /** Gives the stop as it stands, with what its last look found. */
  keep<At extends Stamp>(steps: StopSteps<At>): StopState<At> {
    const stop = { ...steps, found: this.#roster.found() };
    const next = merged(this.#written, stop);
    if (next && this.#record.keep(stop)) this.#written = next;
    return stop;
  }
}
