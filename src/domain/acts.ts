import { elapsedHere, type Reading } from "./awake.ts";
import {
  dayOf,
  FLUSH_EVERY,
  isRecorded,
  type Recorded,
  Tally,
  type WaitRecord,
} from "./wait-record.ts";

/**
 * How an act waits for the queue. `blocking`: one try that waits the whole of what is left of its budget, in one
 * synchronous wait. `yielding`: tries of `TRY_WAIT` milliseconds one after the other, with a pause between them (the
 * executor `whileBusy` makes them), for a write that must be done and may take a minute.
 */
export type Executor = "blocking" | "yielding";

/** What an executor tells of one call, once: the work was done, or the last try found the queue busy. */
export type Outcome = "served" | "gave-up";

interface Row {
  executor: Executor;
  /** Milliseconds the act may spend taking locks, in all, from its first try to its last. */
  wait: number;
  recorded: Recorded;
}

/**
 * The longest one try of a yielding act waits: what a writer waited for each statement before the acts, the most a
 * stop request could be left unanswered. One fact, whatever the act.
 */
export const TRY_WAIT = 10_000;

/** How long one look of the live screen waits for a writer: it is asked again a second later. */
const LIVE_LOOK = 500;

/**
 * The one table of waits: every act of the program, the executor that runs it and how long it may wait for the queue.
 * Its values are the ones of the waits it replaced (`end` is the two it spanned, a `record` of 60 s and a `remember`
 * of 10 s), so that building it changed little of what a person sees (the exceptions are stated in `CHANGELOG.md`).
 * A wait is a property of the act, never of a store, a connection or a call: no other file holds a number of
 * milliseconds for the queue.
 */
export const ACT_WAITS = {
  /** One poll of a job that waits for its turn, asked again at its own pace. */
  runPoll: { executor: "blocking", wait: 10_000, recorded: true },
  /** What holds the place of a started command, and where its processes are kept: the command must not start without. */
  start: { executor: "yielding", wait: 60_000, recorded: true },
  /** The same for a command that a terminal reaches, already launched. */
  track: { executor: "yielding", wait: 10_000, recorded: true },
  /** The end of a run: the place given back and what it showed (a `record` of 60 s), then its history (a `remember` of 10 s). */
  end: { executor: "yielding", wait: 70_000, recorded: true },
  /** The history of a pass that was kept. */
  pass: { executor: "blocking", wait: 10_000, recorded: true },
  /** `menisk status`: the upgrade of the queue, the update check, the sweep. */
  status: { executor: "blocking", wait: 10_000, recorded: true },
  /** One look of `menisk status --live`. */
  live: { executor: "blocking", wait: LIVE_LOOK, recorded: true },
  /** What `menisk tokens` indexes of one transcript. */
  usage: { executor: "blocking", wait: 10_000, recorded: true },
  /** What `menisk tokens` reports. */
  usageReport: { executor: "blocking", wait: 10_000, recorded: true },
  /** The hook, which is on the way of every command: in doubt it lets the work pass. */
  hook: {
    executor: "blocking",
    wait: 50,
    recorded: { not: "a design value, not tuned from measures, run 100 000 times a day" },
  },
  /** `menisk history`, which a person asks once. */
  history: { executor: "blocking", wait: 5_000, recorded: true },
  /** `menisk explain`, which a person asks once. */
  explain: {
    executor: "blocking",
    wait: 5_000,
    recorded: { not: "it only reads, which is what it promises" },
  },
} as const satisfies Record<string, Row>;

export type ActName = keyof typeof ACT_WAITS;

/** The acts whose waits are recorded, as the table says. */
export type RecordedName = {
  [Name in ActName]: (typeof ACT_WAITS)[Name]["recorded"] extends true ? Name : never;
}[ActName];

/**
 * The acts a process made for the act `N` may run: those the table records when it records `N`, those it does not
 * otherwise. A process that keeps no record cannot be given an act whose count it would lose.
 */
export type RecordedLike<N extends ActName> = N extends RecordedName
  ? RecordedName
  : Exclude<ActName, RecordedName>;

/** The table an `Acts` is built from: the one of the program, or a test's own. */
export type ActTable = Record<ActName, Row>;

/** The one reading of time of an act: the real clock in the program, a test's own in a test. */
export interface ActClock {
  now(): Reading;
}

/**
 * What a store accepts to take a lock: never a number of milliseconds. It sets how long the lock may be waited for
 * (`wait`), and times the taking of it with the clock of its act, the only clock there is, so that what the work does
 * inside a transaction is never counted as a wait for the queue.
 */
export interface Attempt {
  /** Milliseconds the lock may be waited for. */
  readonly wait: number;
  /**
   * Takes the lock and charges its time to the act. A lock that fails is charged at least the wait it was granted:
   * SQLite answers busy at once when waiting could not help (a deadlock), and a busy that cost nothing would keep a
   * yielding act trying for ever.
   */
  acquire(lock: () => void): void;
}

/**
 * A short flow of statements with one meaning (the end of a run, a poll, a look), started once by `Acts.run` and
 * passed to every call of that flow: it owns the budget of the whole flow. Value object with state: what it has
 * waited, and what its executors told.
 */
export class Act {
  readonly name: ActName;
  readonly executor: Executor;
  /** Milliseconds the act may wait, of the row it ran under. */
  readonly budget: number;
  readonly #clock: ActClock;
  #waited = 0;
  readonly #reports: Outcome[] = [];

  constructor(name: ActName, { executor, wait }: Row, clock: ActClock) {
    this.name = name;
    this.executor = executor;
    this.budget = wait;
    this.#clock = clock;
  }

  /** Milliseconds spent taking locks, and nothing else: not the work of a transaction, not what the flow does between. */
  waited(): number {
    return this.#waited;
  }

  /** What is left of the budget. At 0 an attempt still makes one try that does not wait, so a free queue is served. */
  remaining(): number {
    return Math.max(0, this.budget - this.#waited);
  }

  /** The one attempt of a blocking act, which waits for all that is left. */
  attempt(): Attempt {
    if (this.executor !== "blocking") throw new Error(`${this.name} yields: it runs in whileBusy`);
    return this.#attemptOf(this.remaining());
  }

  /** One try of a yielding act, called by `whileBusy` only. */
  nextTry(): Attempt {
    if (this.executor !== "yielding") throw new Error(`${this.name} blocks: it runs in blocking`);
    return this.#attemptOf(Math.min(TRY_WAIT, this.remaining()));
  }

  /** What an executor says of its call, once. */
  report(outcome: Outcome): void {
    this.#reports.push(outcome);
  }

  /** What the executors said, one outcome for each call, in order. */
  reported(): readonly Outcome[] {
    return this.#reports;
  }

  #attemptOf(wait: number): Attempt {
    return {
      wait,
      acquire: (lock) => {
        const start = this.#clock.now();
        const measured = () => elapsedHere(start, this.#clock.now());
        try {
          lock();
        } catch (error) {
          this.#waited += Math.max(measured(), wait);
          throw error;
        }
        this.#waited += measured();
      },
    };
  }
}

/** How an act ended for its record: a busy it could not wait out outweighs what was served; no call, no outcome. */
export function outcomeOf(reports: readonly Outcome[]): Outcome | undefined {
  return reports.includes("gave-up") ? "gave-up" : reports[0];
}

/**
 * The one catch of the record: a failure of the clock, of the counting or of the file never replaces the result or
 * the error of an act.
 */
function quietly(step: () => void): void {
  try {
    step();
  } catch {
    // The record is never worth more than the act it counts.
  }
}

/**
 * The Factory of acts: built from the table, a clock and the record of waits, it is the one entry point of an act, and
 * nothing else makes one. It counts every recorded act as it ends and says nothing to a person.
 */
export class Acts<N extends ActName = ActName> {
  readonly #table: ActTable;
  readonly #clock: ActClock;
  readonly #record: WaitRecord;
  readonly #tally = new Tally();
  /** When the record was last written; the reading of the first act that was counted, before. */
  #lastWrite: Reading | undefined;

  constructor({ table, clock, record }: { table: ActTable; clock: ActClock; record: WaitRecord }) {
    this.#table = table;
    this.#clock = clock;
    this.#record = record;
  }

  /** Runs a flow as the act `name`, which it is given: a flow is one act, whatever its transactions. */
  run<T>(name: N, flow: (act: Act) => Promise<T>): Promise<T>;
  run<T>(name: N, flow: (act: Act) => T): T;
  run(name: N, flow: (act: Act) => unknown): unknown {
    const act = new Act(name, this.#table[name], this.#clock);
    let result: unknown;
    try {
      result = flow(act);
    } catch (error) {
      this.#close(act);
      throw error;
    }
    if (result instanceof Promise) return result.finally(() => this.#close(act));
    this.#close(act);
    return result;
  }

  /** Writes what was counted and empties it; nothing is called for nothing. `now` is absent when the process ends. */
  flush(now?: Reading): void {
    const lines = this.#tally.drain();
    if (lines.length === 0) return;
    quietly(() => this.#record.add(lines));
    if (now) this.#lastWrite = now;
  }

  /** The one end of an act: counted in memory, written when the last write is `FLUSH_EVERY` old. */
  #close(act: Act): void {
    quietly(() => {
      const outcome = outcomeOf(act.reported());
      if (!isRecorded(this.#table[act.name]) || outcome === undefined) return;
      const now = this.#clock.now();
      this.#lastWrite ??= now;
      this.#tally.count(act.name, dayOf(now.wall), act.budget, outcome, act.waited());
      if (elapsedHere(this.#lastWrite, now) >= FLUSH_EVERY) this.flush(now);
    });
  }
}
