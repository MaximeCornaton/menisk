// A queue in memory played through `decide`, the one decision of a poll, with nothing of the app or the adapters: for
// the tests of the domain that ask who starts over hours of a machine. Every job of it lives.
import { lasted, type Stamp } from "../../src/domain/awake.ts";
import { type Changes, decide, type Snapshot } from "../../src/domain/decide.ts";
import { dateSessions, type Machine } from "../../src/domain/queue.ts";
import { refusalId, refusedFor } from "../../src/domain/refusal.ts";
import { MINUTE } from "../../src/domain/units.ts";
import { TurnsBook } from "../turns-book.ts";

/** What a job that arrives is made of. */
export interface Arrival {
  id: number;
  cost: number;
  session: number;
  priority: boolean;
  commandId: string;
}

type Waiting = Arrival & { queuedAt: number };
type Running = Arrival & { startedAt: number };

const LIVES = { wrapper: true, command: false, contained: false };
const ROW = { content: null, timeout: 1 };

/** A time of the queue, in minutes, as the two clocks read it. */
export const minute = (at: number): Stamp => ({ wall: at * MINUTE, awake: at * MINUTE });

export class PlayedQueue {
  waiting: Waiting[] = [];
  running: Running[] = [];
  readonly turns = new TurnsBook();

  arrive(job: Arrival, at: number): void {
    this.waiting.push({ ...job, queuedAt: minute(at).wall });
  }

  /** A waiting job is given up: what is written of it stays. */
  cancel(id: number): void {
    this.waiting = this.waiting.filter((job) => job.id !== id);
  }

  end(ids: ReadonlySet<number>): void {
    this.running = this.running.filter((job) => !ids.has(job.id));
  }

  /** The queue as a poll at `now` reads it. */
  read(now: Stamp): Pick<Snapshot, "waiting" | "due" | "running" | "refusals"> {
    const known = this.waiting.map((job) => ({
      ...job,
      ...ROW,
      pid: job.id,
      startedAt: null,
      startedAwake: null,
      refusedFor: refusedFor(this.turns.refusals.get(refusalId(job)), now),
    }));
    const { waiting, due } = dateSessions(known, this.turns.servedAt, now.wall);
    const running = this.running.map((job) => ({
      ...job,
      ...ROW,
      pid: job.id,
      startedAwake: job.startedAt,
      ran: lasted({ wall: job.startedAt, awake: job.startedAt }, now),
    }));
    return { waiting, due, running, refusals: this.turns.refusals };
  }

  /** One waiting job asks at the minute `at`: what it is told, and what the queue was as it asked. */
  poll(id: number, machine: Machine, at: number) {
    const now = minute(at);
    const read = this.read(now);
    const alive = new Map([...this.waiting, ...this.running].map((job) => [job.id, LIVES]));
    const asker = { kind: "waiting", id, vacantFor: 0 } as const;
    const { changes, told } = decide({ ...read, asker, alive }, machine, now);
    this.#apply(changes, now);
    return { told, read };
  }

  #apply(changes: Changes, now: Stamp): void {
    this.turns.keep(changes);
    const { start } = changes;
    if (!start) return;
    for (const job of this.waiting.filter((one) => one.id === start.id)) {
      this.running.push({ ...job, startedAt: now.wall });
    }
    this.cancel(start.id);
  }
}
