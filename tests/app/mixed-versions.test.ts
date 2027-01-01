import { expect, test } from "bun:test";
import { commandIdOf } from "../../src/adapters/queue/jobs.ts";
import { POLL, type Pressure } from "../../src/domain/queue.ts";
import type { StoredJob } from "../../src/domain/stored-queue.ts";
import { machineAt } from "../domain/machines.ts";
import { QueueModel } from "../queue-model.ts";
import { at } from "../support.ts";
import { sequence } from "../turns-book.ts";
import { Menisk0196Queue } from "./rules-0196.ts";

// Jobs of 0.19.6 and of this version wait on one queue.db. Each process starts its own job only, and only when its own
// reading of the queue says so: two readings that disagree on who goes first would wait for ever.

const QUEUES = 2000;
/** More rounds than a queue of `MOST_JOBS` that runs one job at a time needs, its lost turns included. */
const MOST_ROUNDS = 400;
const MOST_JOBS = 8;
/** Rounds during which jobs arrive, and the most a job runs for. */
const ARRIVALS = 12;
const RUNS_FOR = 6;
const SESSIONS = 4;
const WEIGHTS = [0.3, 1, 2, 4, 9, 25];
const PRESSURES: readonly Pressure[] = ["normal", "normal", "warning", "critical"];

interface Arriving {
  round: number;
  job: StoredJob;
  old: boolean;
}

function arriving(id: number, pick: (below: number) => number, round: number): Arriving {
  const task = `task ${id}`;
  const cost = at(WEIGHTS, pick(WEIGHTS.length));
  const job: StoredJob = {
    id,
    pid: id,
    born: "then",
    session: 1 + pick(SESSIONS),
    class: "tool",
    task,
    line: task,
    commandId: commandIdOf(task),
    folder: "/",
    content: null,
    priority: pick(8) === 0,
    defaultCost: cost,
    weight: cost,
    timeout: 1,
    queuedAt: round * POLL,
    queuedAwake: null,
    startedAt: null,
    startedAwake: null,
    command: null,
    container: null,
  };
  return { round, job, old: pick(2) === 0 };
}

/**
 * Plays one random queue, one round for each `POLL`, and gives the jobs that never started. `stopped` jobs are
 * never asked for, as ones of a process that was stopped.
 */
function play(seed: number, stopped: number): { left: StoredJob[]; old: Set<number> } {
  const pick = sequence(seed);
  const queue = new QueueModel();
  const older = new Menisk0196Queue(queue);
  const pressure = at(PRESSURES, pick(PRESSURES.length));
  const machine = machineAt(undefined, pressure);
  const closes = pick(2) === 0;
  const jobs = Array.from({ length: 2 + pick(MOST_JOBS - 1) }, (_, index) =>
    arriving(index + 1, pick, pick(ARRIVALS)),
  ).sort((a, b) => a.round - b.round || a.job.id - b.job.id);
  const old = new Set(jobs.filter((one) => one.old).map(({ job }) => job.id));
  const halted = new Set(jobs.filter(() => stopped > 0 && stopped-- > 0).map(({ job }) => job.id));
  const ends = new Map<number, number>();
  for (let round = 0; round < MOST_ROUNDS; round++) {
    const now = { wall: round * POLL, awake: round * POLL };
    queue.waiting.push(...jobs.filter((one) => one.round === round).map(({ job }) => job));
    queue.running = queue.running.filter(({ id }) => (ends.get(id) ?? 0) > round);
    for (const { id } of queue.waiting.toSorted(() => pick(3) - 1)) {
      if (halted.has(id)) continue;
      const starts = old.has(id)
        ? older.poll(id, pressure, closes, now)
        : queue.poll(id, machine, now);
      if (starts) ends.set(id, round + 1 + pick(RUNS_FOR));
    }
  }
  return {
    left: jobs.map(({ job }) => job).filter(({ id }) => !ends.has(id) && !halted.has(id)),
    old,
  };
}

const seeds = Array.from({ length: QUEUES }, (_, index) => index + 1);

test("whatever the mix of versions, the order of arrival and the sizes, every job ends", () => {
  expect(seeds.filter((seed) => play(seed, 0).left.length > 0)).toEqual([]);
});

// One of 0.19.6 may still wait for ever behind a stopped one: nothing here can mend what it runs.
test("a job that is stopped holds no job of this version, whatever the mix", () => {
  const held = seeds.filter((seed) => {
    const { left, old } = play(seed, 1);
    return left.some(({ id }) => !old.has(id));
  });
  expect(held).toEqual([]);
});
