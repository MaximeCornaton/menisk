import { elapsedHere, type Reading } from "./awake.ts";
import { quietly } from "./quietly.ts";
import { MINUTE } from "./units.ts";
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

/** How an act ended, for its record: it took a lock, or a refused one spent what was left of its budget. */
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

/** How long one try of a flow that is soon asked again waits for a writer, so that its process is not held up. */
const ASKED_AGAIN = 500;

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
  /** A job that waited with a row takes it out as it goes beside the queue: asked again at each poll. */
  leave: { executor: "blocking", wait: ASKED_AGAIN, recorded: true },
  /** What holds the place of a started command, and where its processes are kept: the command must not start without. */
  start: { executor: "yielding", wait: MINUTE, recorded: true },
  /** The same for a command that a terminal reaches, already launched. */
  track: { executor: "yielding", wait: 10_000, recorded: true },
  /** The end of a run: the place given back and what it showed (a `record` of 60 s), then its history (a `remember` of 10 s). */
  end: { executor: "yielding", wait: 70_000, recorded: true },
  /** The history of a pass that was kept. */
  pass: { executor: "blocking", wait: 10_000, recorded: true },
  /** What a stop writes down between two of its looks: it is tried again at the next, and no signal waits for it. */
  stopRecord: { executor: "blocking", wait: 0, recorded: true },
  /** `menisk status`: the upgrade of the queue, the update check, the sweep. */
  status: { executor: "blocking", wait: 10_000, recorded: true },
  /** One look of `menisk status --live`. */
  live: { executor: "blocking", wait: ASKED_AGAIN, recorded: true },
  /** `menisk mode`, which a person asks once: it reads the choice or writes it. */
  mode: { executor: "blocking", wait: 10_000, recorded: true },
  /** What `menisk tokens` reads and writes of its index, for one batch of transcripts. */
  usage: { executor: "blocking", wait: 10_000, recorded: true },
  /** What `menisk tokens` reports. */
  usageReport: { executor: "blocking", wait: 10_000, recorded: true },
  /** The hook, which is on the way of every command: in doubt it lets the work pass. */
  hook: {
    executor: "blocking",
    wait: 50,
    recorded: { not: "a design value, not tuned from measures" },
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
 * otherwise. A process that keeps no record cannot be given an act whose count it would lose. `N` is taken whole: a
 * union of both kinds says neither, and gives no act at all.
 */
export type RecordedLike<N extends ActName> = [N] extends [RecordedName]
  ? RecordedName
  : [N] extends [Exclude<ActName, RecordedName>]
    ? Exclude<ActName, RecordedName>
    : never;

/** The table an `Acts` is built from: the one of the program, or a test's own. */
export type ActTable = Record<ActName, Row>;

/**
 * Another process holds the lock for longer than the attempt allows: the one failure of `Attempt.acquire` that is
 * worth another try, and the one that makes an act give up.
 */
export class LockBusy extends Error {}

/** The one reading of time of an act: the real clock in the program, a test's own in a test. */
export interface ActClock {
  now(): Reading;
}

/**
 * What a store accepts to take a lock: never a number of milliseconds. It sets how long the lock may be waited for
 * (`wait`), and times the taking of it with the clock of its act, the only clock there is, so that what the work does
 * inside a transaction is never counted as a wait for the queue.
 *
 * Only an `Act` makes one, and only `Acts.run` makes an `Act`, so that a store takes no lock that its act does not see.
 * Both classes are given away as types only, and the private field is the key of this one: an object written by hand, or
 * spread from a real attempt, is not one.
 */
class Attempt {
  /** Milliseconds the lock may be waited for. */
  readonly wait: number;
  readonly #charged: (lock: () => void) => void;

  constructor(wait: number, charged: (lock: () => void) => void) {
    this.wait = wait;
    this.#charged = charged;
  }

  /**
   * Takes the lock and charges its time to the act. A lock that fails is charged at least the wait it was granted:
   * SQLite answers busy at once when waiting could not help (a deadlock), and a busy that cost nothing would keep a
   * yielding act trying for ever. `lock` throws `LockBusy` when the lock was held for longer than `wait` allows.
   */
  acquire(lock: () => void): void {
    this.#charged(lock);
  }
}

/**
 * A short flow of statements with one meaning (the end of a run, a poll, a look), started once by `Acts.run` and
 * passed to every call of that flow: it owns the budget of the whole flow, and its outcome, from what its attempts
 * saw of the lock. Value object with state.
 */
class Act {
  readonly name: ActName;
  readonly executor: Executor;
  /** Milliseconds the act may wait, of the row it ran under. */
  readonly budget: number;
  readonly #clock: ActClock;
  #waited = 0;
  #taken = false;
  /** Whether the lock of the last attempt was refused: false for one that took it, failed otherwise or asked for none. */
  #refused = false;
  #gaveUp = false;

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

  /** Whether another try is worth making: the last one was refused its lock and budget is left. */
  triesAgain(): boolean {
    return this.#refused && this.remaining() > 0;
  }

  /** A give-up outweighs what was served before or after it; an act that met no lock has no outcome. */
  outcome(): Outcome | undefined {
    if (this.#gaveUp) return "gave-up";
    return this.#taken ? "served" : undefined;
  }

  #attemptOf(wait: number): Attempt {
    this.#refused = false;
    return new Attempt(wait, (lock) => {
      const start = this.#clock.now();
      const measured = () => elapsedHere(start, this.#clock.now());
      try {
        lock();
      } catch (error) {
        this.#waited += Math.max(measured(), wait);
        this.#refused = error instanceof LockBusy;
        this.#gaveUp ||= this.#refused && this.remaining() === 0;
        throw error;
      }
      this.#waited += measured();
      this.#taken = true;
      this.#refused = false;
    });
  }
}

export type { Act, Attempt };

/**
 * The Factory of acts: built from the table, a clock and the record of waits, it is the one entry point of an act, and
 * nothing else makes one. It counts every recorded act as it ends and says nothing to a person.
 *
 * `in`: the acts it may run are only ever taken from its caller, so that an `Acts` for some never passes for an
 * `Acts` for more, whatever the bivariance of its methods would let through.
 */
export class Acts<in N extends ActName> {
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
      const outcome = act.outcome();
      if (!isRecorded(this.#table[act.name]) || outcome === undefined) return;
      const now = this.#clock.now();
      this.#lastWrite ??= now;
      this.#tally.count(act.name, dayOf(now.wall), act.budget, outcome, act.waited());
      if (elapsedHere(this.#lastWrite, now) >= FLUSH_EVERY) this.flush(now);
    });
  }
}
