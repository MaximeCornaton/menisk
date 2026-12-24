import type { Reading } from "./awake.ts";
import type { StopStep, StopSteps } from "./end-of-place.ts";
import { type ProcessIdentity, type Roster, textOf } from "./processes.ts";

/** What is written down of one stop, whoever makes it: its steps, and every process that its looks found. */
export interface StopState extends StopSteps {
  found: readonly ProcessIdentity[];
}

/** Where a stop writes down what it does, for whoever goes on with it if its maker dies. */
export interface StopRecord {
  /** False when it could not be written now: it never waits, and never fails the stop. */
  keep(stop: StopState): boolean;
}

/**
 * What a write makes of what is stored: the first ask and the first force stay, and all that was found is held.
 * Undefined when it would change nothing.
 */
export function merged(stored: StopState | undefined, news: StopState): StopState | undefined {
  if (!stored) return news;
  const known = new Set(stored.found.map(textOf));
  const added = news.found.filter((one) => !known.has(textOf(one)));
  const forced = stored.forced ?? news.forced;
  if (added.length === 0 && forced === stored.forced) return undefined;
  return { asked: stored.asked, forced, found: [...stored.found, ...added] };
}

/** What a sweep gives to the one step it makes of a stop. */
export interface StepOrder {
  record: StopRecord;
  /** The stop as it was written before this step, undefined when this step begins it. */
  before: StopSteps | undefined;
  /** The step that is due, undefined to write down only what the look finds. */
  step: StopStep | undefined;
  /** What the step is stamped with. */
  at: { now(): Reading };
}

/** The record of a stop that has none: the guard, and a job beside the queue or inside another. */
export const NO_RECORD: StopRecord = { keep: () => true };

/**
 * What one stop has written down so far: only news reaches its record (the ask, the first force, a process not yet
 * written), and news that was not taken is told again at the next look.
 */
export class StopLog {
  readonly #record: StopRecord;
  readonly #roster: Roster;
  readonly #written = new Set<string>();

  constructor(record: StopRecord, roster: Roster) {
    this.#record = record;
    this.#roster = roster;
  }

  keep({ asked, forced }: StopSteps): void {
    const found = this.#roster.found();
    const marks = ["asked", ...(forced ? ["forced"] : []), ...found.map(textOf)];
    if (marks.every((mark) => this.#written.has(mark))) return;
    if (!this.#record.keep({ asked, forced, found })) return;
    for (const mark of marks) this.#written.add(mark);
  }
}
