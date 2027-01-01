import { queueState, type StateReads } from "../src/app/queue-state.ts";
import { lasted, type Stamp } from "../src/domain/awake.ts";
import { decide, vacantSince } from "../src/domain/decide.ts";
import type { Past } from "../src/domain/estimate.ts";
import type { Machine } from "../src/domain/queue.ts";
import type { StoredJob, StoredRunningJob } from "../src/domain/stored-queue.ts";
import { TurnsBook } from "./turns-book.ts";

/** No run of a task is remembered. */
export const NO_PAST: Past = { own: [], behind: [], alike: [] };
const LIVES = { wrapper: true, command: false, contained: false };

/**
 * A queue in memory, read by `queueState`, decided by `decide` and written as `poll` writes the store: for a test that
 * asks thousands of times. Every job of it lives.
 */
export class QueueModel {
  waiting: StoredJob[] = [];
  running: StoredRunningJob[] = [];
  readonly turns = new TurnsBook();
  readonly reads: StateReads;
  /** What each job keeps between two asks (`vacantSince`). */
  readonly #vacant = new Map<number, Stamp>();

  constructor(past: StateReads["runs"]["past"] = () => NO_PAST) {
    this.reads = {
      jobs: { waiting: () => this.waiting, running: () => this.running },
      runs: { past },
      turns: {
        servedAt: this.turns.servedAt,
        refusals: () => [...this.turns.refusals.values()],
      },
    };
  }

  /** A waiting job asks once: whether it starts. */
  poll(id: number, machine: Machine, now: Stamp): boolean {
    const state = queueState(this.reads, now);
    const alive = new Map([...this.waiting, ...this.running].map((job) => [job.id, LIVES]));
    const since = this.#vacant.get(id);
    const asker = { kind: "waiting", id, vacantFor: since ? lasted(since, now) : 0 } as const;
    const { changes, told } = decide({ ...state, asker, alive }, machine, now);
    const kept = vacantSince(since, told, now);
    if (kept) this.#vacant.set(id, kept);
    else this.#vacant.delete(id);
    this.turns.keep(changes);
    if (changes.start) this.start(changes.start.id, changes.start.cost, now);
    return changes.start !== undefined;
  }

  start(id: number, cost: number, { wall, awake }: Stamp): void {
    const started = this.waiting.filter((job) => job.id === id);
    this.waiting = this.waiting.filter((job) => job.id !== id);
    for (const job of started)
      this.running.push({ ...job, cost, startedAt: wall, startedAwake: awake });
  }
}
