import type { Stamp } from "../../src/domain/awake.ts";
import type { Pressure } from "../../src/domain/queue.ts";
import type { StoredJob } from "../../src/domain/stored-queue.ts";
import type { QueueModel } from "../queue-model.ts";

/**
 * Who goes first for a process of Menisk 0.19.6, frozen and cut to what decides whether it can wait for ever: two
 * lanes, each with its own order, its own dates and its own room, and a refused job that closes its lane. Its dates of
 * the large lane are the rows this version shares (`LANE_IN_STORE`); those of the small lane are its own. Never update
 * it to follow the sources: it is the other process the new one lives beside.
 */
const LARGE = { memory: 10, jobs: 5 };
const SMALL = { memory: 3, jobs: 4 };
const SMALL_EACH = 1.5;

type Lane = "small" | "large";
const laneOf = (cost: number): Lane => (cost <= SMALL_EACH ? "small" : "large");
const costOf = ({ weight }: StoredJob): number => weight ?? 0;

const byPriorityThenAge = (a: StoredJob, b: StoredJob) =>
  Number(b.priority) - Number(a.priority) || a.id - b.id;

export class Menisk0196Queue {
  readonly #queue: QueueModel;
  /** The dates of the small lane: this version neither reads nor writes them. */
  readonly #small = new Map<number, number>();

  constructor(queue: QueueModel) {
    this.#queue = queue;
  }

  #servedAt(lane: Lane, session: number): number | null {
    return lane === "large"
      ? this.#queue.turns.servedAt(session)
      : (this.#small.get(session) ?? null);
  }

  #serve(lane: Lane, session: number, at: number): void {
    if (lane === "large") this.#queue.turns.serve(session, at);
    else this.#small.set(session, at);
  }

  /** The order of one lane: priority jobs, then sessions in turns. A date it lacks is written as it looks. */
  #order(lane: Lane): StoredJob[] {
    const jobs = this.#queue.waiting.filter((job) => laneOf(costOf(job)) === lane);
    for (const { session, queuedAt } of jobs) {
      if (this.#servedAt(lane, session) === null) this.#serve(lane, session, queuedAt);
    }
    const seen = new Map<number, number>();
    return jobs
      .sort(byPriorityThenAge)
      .map((job) => {
        const turn = seen.get(job.session) ?? 0;
        seen.set(job.session, turn + 1);
        return { job, turn, date: this.#servedAt(lane, job.session) ?? job.queuedAt };
      })
      .sort(
        (a, b) =>
          Number(b.job.priority) - Number(a.job.priority) ||
          a.turn - b.turn ||
          a.date - b.date ||
          a.job.id - b.job.id,
      )
      .map(({ job }) => job);
  }

  /** The jobs its pass over both lanes would start. `closes` says that a refused job lets none pass it. */
  #starting(pressure: Pressure, closes: boolean): StoredJob[] {
    const taken = this.#queue.running.map((job) => ({ cost: job.cost, lane: laneOf(job.cost) }));
    const starting: StoredJob[] = [];
    const orders = (["small", "large"] as const)
      .map((lane) => ({ lane, order: this.#order(lane) }))
      .sort((a, b) => {
        const [first, second] = [a.order[0], b.order[0]];
        return first && second ? byPriorityThenAge(first, second) : 0;
      });
    for (const { lane, order } of orders) {
      const room = lane === "large" ? LARGE : SMALL;
      for (const job of order) {
        const cost = costOf(job);
        const beside = taken.filter((other) => other.lane === lane);
        const sum = beside.reduce((total, other) => total + other.cost, cost);
        const full =
          beside.length > 0 &&
          (beside.some((other) => other.cost > room.memory) ||
            beside.length >= room.jobs ||
            sum > room.memory);
        // Under a short machine one large job at a time, and out of memory one job at all.
        const held =
          (pressure === "critical" && taken.length > 0) ||
          (pressure === "warning" && lane === "large" && beside.length > 0);
        if (full || held) {
          if (closes) break;
          continue;
        }
        taken.push({ cost, lane });
        starting.push(job);
      }
    }
    return starting;
  }

  /** One poll of one of its processes: whether its job starts. */
  poll(id: number, pressure: Pressure, closes: boolean, now: Stamp): boolean {
    const turn = this.#starting(pressure, closes).find((job) => job.id === id);
    if (!turn) return false;
    const lane = laneOf(costOf(turn));
    const passes = this.#queue.waiting.some(
      (other) =>
        other.session === turn.session &&
        laneOf(costOf(other)) === lane &&
        byPriorityThenAge(other, turn) < 0,
    );
    if (!passes) this.#serve(lane, turn.session, now.wall);
    this.#queue.start(id, costOf(turn), now);
    return true;
  }
}
