import { expect, test } from "bun:test";
import {
  commandIdOf,
  type StoredJob,
  type StoredRunningJob,
} from "../../src/adapters/queue-store.ts";
import { queueState, type StateReads } from "../../src/app/queue-state.ts";
import { estimate, type Past } from "../../src/domain/estimate.ts";
import type { Capacity } from "../../src/domain/machine.ts";
import {
  HEAD_PATIENCE,
  isTurnOfSession,
  laneOf,
  type Pressure,
  serve,
} from "../../src/domain/queue.ts";
import { type HeldRefusal, refusalChanges, refusalId } from "../../src/domain/refusal.ts";
import { MINUTE } from "../../src/domain/units.ts";
import { at } from "../support.ts";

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
  threads: 3,
  workers: 1,
};

/** A fixed sequence: a failure names its queue, which this gives again. */
function sequence(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
}

/**
 * What each version that may share the queue runs at once: 0.7.0 takes fewer large jobs than the later ones, and
 * 0.11.0 and before fewer small ones than this one on a machine of few cores.
 */
const CAPACITIES = {
  "0.7.0": { ...NEW, large: { ...NEW.large, jobs: 3 } },
  "0.8.0": NEW,
  "0.11.0": { ...NEW, small: { ...NEW.small, jobs: 2 } },
  new: NEW,
} satisfies Record<string, Capacity>;

type Version = keyof typeof CAPACITIES;
const VERSIONS: readonly Version[] = ["0.7.0", "0.8.0", "0.11.0", "new"];

interface Waiter {
  version: Version;
  row: StoredJob;
}

const passes = (peak: number): Past => ({
  own: Array.from({ length: PASSES }, () => ({ peak, showsNeed: true })),
  behind: [],
  alike: [],
});

/**
 * The rule of the released versions, written here as it is frozen: a figure in `given_cost` is the weight, else
 * the runs as they are now are weighed against the rule. A refused job closes its lane at once, which `serve`
 * does behind a job refused for `HEAD_PATIENCE`.
 */
function oldState(
  waiting: readonly StoredJob[],
  running: readonly StoredRunningJob[],
  past: (task: string) => Past,
  served: (lane: string, session: number) => number | null,
  capacity: Capacity,
) {
  return {
    waiting: waiting.map((job) => {
      const cost =
        job.weight ??
        estimate(past(job.task), { ...DESCRIBED, fallback: job.defaultCost, given: null }).cost;
      const lane = laneOf(cost, capacity);
      return { ...job, cost, lane, servedAt: served(lane, job.session), refusedFor: HEAD_PATIENCE };
    }),
    running: running.map((job) => ({ ...job, lane: laneOf(job.cost, capacity) })),
  };
}

/** Drains one random queue, and gives whether it emptied. */
function drains(seed: number): boolean {
  const pick = sequence(seed);
  const weight = () => at(WEIGHTS, pick(WEIGHTS.length));
  const pasts = new Map<string, Past>();
  const served = new Map<string, number>();
  const held = new Map<string, HeldRefusal>();
  const past = (task: string) => pasts.get(task) ?? { own: [], behind: [], alike: [] };
  const servedAt = (lane: string, session: number) => served.get(`${lane} ${session}`) ?? null;
  const pressure: Pressure = pick(4) === 0 ? "critical" : "normal";

  let waiting: Waiter[] = Array.from({ length: 2 + pick(MOST_JOBS - 1) }, (_, index) => {
    const task = `task ${index}`;
    const defaultCost = weight();
    const version = at(VERSIONS, pick(VERSIONS.length));
    // What the runs said when the job entered, and what `--cost` gave.
    if (pick(2) === 0) pasts.set(task, passes(weight()));
    const given = pick(4) === 0 ? weight() : null;
    const entry = estimate(past(task), { ...DESCRIBED, fallback: defaultCost, given }).cost;
    const row: StoredJob = {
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
    return { version, row };
  });
  // The runs move while the jobs wait.
  for (const { row } of waiting) if (pick(2) === 0) pasts.set(row.task, passes(weight()));

  let running: (StoredRunningJob & { ends: number })[] = [];
  const reads: StateReads = {
    waiting: () => waiting.map(({ row }) => row),
    running: () => running,
    past,
    servedAt,
    refusals: () => [...held.values()],
  };
  // One round is a minute, on both clocks.
  for (let round = 1; round < MOST_ROUNDS; round++) {
    running = running.filter((job) => job.ends > round);
    for (const waiter of [...waiting].sort(() => pick(3) - 1)) {
      const capacity = CAPACITIES[waiter.version];
      const now = round * MINUTE;
      const stamp = { wall: now, awake: now };
      const state =
        waiter.version === "new"
          ? queueState(reads, capacity, stamp)
          : {
              ...oldState(reads.waiting(), reads.running(), past, servedAt, capacity),
              refusals: null,
            };
      const { starting, heads } = serve(state.waiting, state.running, { capacity, pressure });
      const turn = starting.find((job) => job.id === waiter.row.id);
      // A version of the past writes no refusal and ends none.
      if (state.refusals) {
        const changes = { held: state.refusals, waiting: state.waiting, heads, started: turn };
        const { kept, ended } = refusalChanges({ ...changes, now: stamp });
        for (const one of ended) held.delete(refusalId(one));
        for (const one of kept) held.set(refusalId(one), one);
      }
      if (!turn) continue;
      if (isTurnOfSession(turn, state.waiting)) served.set(`${turn.lane} ${turn.session}`, now);
      waiting = waiting.filter((one) => one !== waiter);
      const ends = round + 1 + pick(RUNS_FOR);
      running.push({ ...waiter.row, startedAt: round, cost: turn.cost, ends });
    }
    if (waiting.length === 0) return true;
  }
  return false;
}

test("a queue that old and new processes drain together always empties", () => {
  const stuck = Array.from({ length: QUEUES }, (_, index) => index + 1).filter(
    (seed) => !drains(seed),
  );
  expect(stuck).toEqual([]);
});
