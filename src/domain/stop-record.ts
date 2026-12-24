import type { StopSteps } from "./end-of-place.ts";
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
