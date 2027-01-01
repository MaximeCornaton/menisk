import { expect, test } from "bun:test";
import { commandIdOf } from "../../src/adapters/queue/jobs.ts";
import type { StateReads } from "../../src/app/queue-state.ts";
import type { Stamp } from "../../src/domain/awake.ts";
import { estimate, type Past } from "../../src/domain/estimate.ts";
import type { Capacity } from "../../src/domain/machine.ts";
import { present } from "../../src/domain/present.ts";
import {
  HEAD_PATIENCE,
  isTurnOfSession,
  laneOf,
  type Machine,
  type Pressure,
  serve,
} from "../../src/domain/queue.ts";
import { MINUTE } from "../../src/domain/units.ts";
import { NO_PAST, QueueModel } from "../queue-model.ts";
import { at } from "../support.ts";
import { sequence } from "../turns-book.ts";

// Jobs of released versions of menisk and of this one wait on one queue.db. Each process starts its own job only, and
// only when its own reading of the queue says so: two readings that disagree on who goes first can wait for ever.

const QUEUES = 3000;
/** More rounds than a queue of `MOST_JOBS` that runs one job at a time needs. */
const MOST_ROUNDS = 200;
const MOST_JOBS = 8;
const RUNS_FOR = 3;
const PASSES = 3;
const SESSIONS = 4;
const WEIGHTS = [0.3, 1, 2, 4, 9, 25];
const CLASS = "tool";
/** A class a rule describes: its jobs do not follow commands like them. */
const DESCRIBED = { unknown: false, ofWrapper: false };
const NEW: Capacity = {
  large: { memory: 10, jobs: 5 },
  small: { memory: 3, jobs: 4, each: 1.5 },
  workers: 1,
};

/** What each version that may share the queue runs at once: 0.7.0 takes fewer large jobs than 0.8.0 and this one. */
const CAPACITIES = {
  "0.7.0": { ...NEW, large: { ...NEW.large, jobs: 3 } },
  "0.8.0": NEW,
  new: NEW,
} satisfies Record<string, Capacity>;

type Version = keyof typeof CAPACITIES;
const VERSIONS: readonly Version[] = ["0.7.0", "0.8.0", "new"];

const passes = (peak: number): Past => ({
  own: Array.from({ length: PASSES }, () => ({ peak, showsNeed: true })),
  behind: [],
  alike: [],
});

/**
 * The rule of the released versions, written here as it is frozen: a figure in `given_cost` is the weight, else
 * the runs as they are now are weighed against the rule. A session never served counts from the arrival of each job. A
 * refused job closes its lane at once, which `serve` does behind a job refused for `HEAD_PATIENCE`.
 */
function oldState({ jobs, runs, turns }: StateReads, capacity: Capacity) {
  return {
    waiting: jobs.waiting().map((job) => {
      const cost =
        job.weight ??
        estimate(runs.past(job.task), { ...DESCRIBED, fallback: job.defaultCost, given: null })
          .cost;
      const lane = laneOf(cost, capacity);
      const counted = turns.servedAt(lane, job.session) ?? job.queuedAt;
      return { ...job, cost, lane, servedAt: counted, refusedFor: HEAD_PATIENCE };
    }),
    running: jobs.running().map((job) => ({ ...job, lane: laneOf(job.cost, capacity) })),
  };
}

/** One poll of a released version: it starts its job and writes its turn, no refusal and no other date. */
function oldPoll(queue: QueueModel, id: number, machine: Machine, now: Stamp): boolean {
  const { waiting, running } = oldState(queue.reads, machine.capacity);
  const turn = serve(waiting, running, machine).starting.find((job) => job.id === id);
  if (!turn) return false;
  if (isTurnOfSession(turn, waiting)) queue.serve(turn, now.wall);
  queue.start(id, turn.cost, now);
  return true;
}

/** Drains one random queue, and gives whether it emptied. */
function drains(seed: number): boolean {
  const pick = sequence(seed);
  const weight = () => at(WEIGHTS, pick(WEIGHTS.length));
  const pasts = new Map<string, Past>();
  const past = (task: string) => pasts.get(task) ?? NO_PAST;
  const queue = new QueueModel(past);
  const versions = new Map<number, Version>();
  const pressure: Pressure = pick(4) === 0 ? "critical" : "normal";

  queue.waiting = Array.from({ length: 2 + pick(MOST_JOBS - 1) }, (_, index) => {
    const task = `task ${index}`;
    const defaultCost = weight();
    const version = at(VERSIONS, pick(VERSIONS.length));
    // What the runs said when the job entered, and what `--cost` gave.
    if (pick(2) === 0) pasts.set(task, passes(weight()));
    const given = pick(4) === 0 ? weight() : null;
    const entry = estimate(past(task), { ...DESCRIBED, fallback: defaultCost, given }).cost;
    versions.set(index + 1, version);
    return {
      id: index + 1,
      pid: index + 1,
      born: "then",
      session: 1 + pick(SESSIONS),
      class: CLASS,
      task,
      line: task,
      commandId: commandIdOf(task),
      folder: "/",
      content: null,
      priority: pick(8) === 0,
      defaultCost,
      weight: version === "new" ? entry : given,
      timeout: 1,
      queuedAt: index,
      queuedAwake: null,
      startedAt: null,
      startedAwake: null,
      command: null,
      container: null,
    };
  });
  // The runs move while the jobs wait.
  for (const { task } of queue.waiting) if (pick(2) === 0) pasts.set(task, passes(weight()));

  const ends = new Map<number, number>();
  // One round is a minute, on both clocks.
  for (let round = 1; round < MOST_ROUNDS; round++) {
    queue.running = queue.running.filter(({ id }) => present(ends.get(id), "end of a run") > round);
    const now = { wall: round * MINUTE, awake: round * MINUTE };
    for (const { id } of queue.waiting.toSorted(() => pick(3) - 1)) {
      const version = present(versions.get(id), "version of a job");
      const machine = { capacity: CAPACITIES[version], pressure };
      const starts =
        version === "new" ? queue.poll(id, machine, now) : oldPoll(queue, id, machine, now);
      if (starts) ends.set(id, round + 1 + pick(RUNS_FOR));
    }
    if (queue.waiting.length === 0) return true;
  }
  return false;
}

test("a queue that old and new processes drain together always empties", () => {
  const stuck = Array.from({ length: QUEUES }, (_, index) => index + 1).filter(
    (seed) => !drains(seed),
  );
  expect(stuck).toEqual([]);
});
