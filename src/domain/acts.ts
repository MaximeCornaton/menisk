import { elapsedHere, type Reading } from "./awake.ts";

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
  runPoll: { executor: "blocking", wait: 10_000 },
  /** What holds the place of a started command, and where its processes are kept: the command must not start without. */
  start: { executor: "yielding", wait: 60_000 },
  /** The same for a command that a terminal reaches, already launched. */
  track: { executor: "yielding", wait: 10_000 },
  /** The end of a run: the place given back and what it showed (a `record` of 60 s), then its history (a `remember` of 10 s). */
  end: { executor: "yielding", wait: 70_000 },
  /** The history of a pass that was kept. */
  pass: { executor: "blocking", wait: 10_000 },
  /** `menisk status`: the upgrade of the queue, the update check, the sweep. */
  status: { executor: "blocking", wait: 10_000 },
  /** One look of `menisk status --live`. */
  live: { executor: "blocking", wait: LIVE_LOOK },
  /** What `menisk tokens` indexes of one transcript. */
  usage: { executor: "blocking", wait: 10_000 },
  /** What `menisk tokens` reports. */
  usageReport: { executor: "blocking", wait: 10_000 },
  /** The hook, which is on the way of every command: in doubt it lets the work pass. */
  hook: { executor: "blocking", wait: 50 },
  /** `menisk history`, which a person asks once. */
  history: { executor: "blocking", wait: 5_000 },
  /** `menisk explain`, which a person asks once. */
  explain: { executor: "blocking", wait: 5_000 },
} as const satisfies Record<string, Row>;

export type ActName = keyof typeof ACT_WAITS;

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
  readonly #budget: number;
  readonly #clock: ActClock;
  #waited = 0;
  readonly #reports: Outcome[] = [];

  constructor(name: ActName, { executor, wait }: Row, clock: ActClock) {
    this.name = name;
    this.executor = executor;
    this.#budget = wait;
    this.#clock = clock;
  }

  /** Milliseconds spent taking locks, and nothing else: not the work of a transaction, not what the flow does between. */
  waited(): number {
    return this.#waited;
  }

  /** What is left of the budget. At 0 an attempt still makes one try that does not wait, so a free queue is served. */
  remaining(): number {
    return Math.max(0, this.#budget - this.#waited);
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

/**
 * The Factory of acts: built from the table and a clock, it is the one entry point of an act, and nothing else makes
 * one. It says nothing to a person.
 */
export class Acts {
  readonly #table: ActTable;
  readonly #clock: ActClock;

  constructor({ table, clock }: { table: ActTable; clock: ActClock }) {
    this.#table = table;
    this.#clock = clock;
  }

  /** Runs a flow as the act `name`, which it is given: a flow is one act, whatever its transactions. */
  run<T>(name: ActName, flow: (act: Act) => T): T {
    return flow(new Act(name, this.#table[name], this.#clock));
  }
}
