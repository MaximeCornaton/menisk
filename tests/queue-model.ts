import { queueState, type StateReads } from "../src/app/queue-state.ts";
import type { Stamp } from "../src/domain/awake.ts";
import { type Changes, decide } from "../src/domain/decide.ts";
import type { Past } from "../src/domain/estimate.ts";
import { type Machine, type TurnKey, turnId } from "../src/domain/queue.ts";
import { type HeldRefusal, refusalId } from "../src/domain/refusal.ts";
import type { StoredJob, StoredRunningJob } from "../src/domain/stored-queue.ts";

/** No run of a task is remembered. */
export const NO_PAST: Past = { own: [], behind: [], alike: [] };
const LIVES = { wrapper: true, command: false, contained: false };

/** A fixed sequence of whole numbers below a bound: a failure names its seed, which gives it again. */
export function sequence(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
}

/**
 * A queue in memory, read by `queueState`, decided by `decide` and written as `poll` writes the store: for a test that
 * asks thousands of times. Every job of it lives.
 */
export class QueueModel {
  waiting: StoredJob[] = [];
  running: StoredRunningJob[] = [];
  readonly #served = new Map<string, number>();
  readonly #refusals = new Map<string, HeldRefusal>();
  readonly reads: StateReads;

  constructor(past: StateReads["runs"]["past"] = () => NO_PAST) {
    this.reads = {
      jobs: { waiting: () => this.waiting, running: () => this.running },
      runs: { past },
      turns: {
        servedAt: (lane, session) => this.#served.get(turnId({ lane, session })) ?? null,
        refusals: () => [...this.#refusals.values()],
      },
    };
  }

  /** A waiting job asks once: whether it starts. */
  poll(id: number, machine: Machine, now: Stamp): boolean {
    const state = queueState(this.reads, machine.capacity, now);
    const alive = new Map([...this.waiting, ...this.running].map((job) => [job.id, LIVES]));
    const { changes } = decide({ ...state, asker: { kind: "waiting", id }, alive }, machine, now);
    this.#apply(changes, now);
    return changes.start !== undefined;
  }

  #apply({ refusals, start, served }: Changes, now: Stamp): void {
    for (const one of refusals.ended) this.#refusals.delete(refusalId(one));
    for (const one of refusals.kept) this.#refusals.set(refusalId(one), one);
    if (start) this.start(start.id, start.cost, now);
    for (const one of served) this.serve(one, one.at);
  }

  serve(turn: TurnKey, at: number): void {
    this.#served.set(turnId(turn), at);
  }

  start(id: number, cost: number, { wall, awake }: Stamp): void {
    const started = this.waiting.filter((job) => job.id === id);
    this.waiting = this.waiting.filter((job) => job.id !== id);
    for (const job of started)
      this.running.push({ ...job, cost, startedAt: wall, startedAwake: awake });
  }
}
