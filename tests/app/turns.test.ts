import { expect, test } from "bun:test";
import { HOUR, SECOND } from "../../src/domain/units.ts";
import { QueueModel } from "../queue-model.ts";
import { HEAVY, MACHINE, newJob, ORIGIN } from "../support.ts";
import { sequence } from "../turns-book.ts";

const SEEDS = 20;
const SESSIONS = 5;
const TURNS = 60;
/** At most so many jobs arrive in a turn: about one, so that the queue neither empties nor grows for ever. */
const ARRIVALS = 2;
/** Milliseconds between two asks, at most: a turn is a few seconds, so that a step of seconds counts. */
const MOST_BETWEEN = 100;

/** By how much the calendar is off the time that passes, at each turn. */
type Calendar = (turn: number, pick: (below: number) => number) => number;

/**
 * How often a session is served twice in a row before one that waited already at its first service, on a machine that
 * holds one job: every job that waits asks at each turn, in any order, while one runs and once it has ended.
 */
function doubleTurns(seed: number, calendar: Calendar): number {
  const pick = sequence(seed);
  const queue = new QueueModel();
  let elapsed = 0;
  let off = 0;
  let id = 0;
  const now = () => {
    elapsed += 1 + pick(MOST_BETWEEN);
    return { wall: ORIGIN.wall + elapsed + off, awake: ORIGIN.awake + elapsed };
  };
  const arrive = () => {
    id += 1;
    const { wall, awake } = now();
    const cost = { defaultCost: HEAVY, weight: HEAVY };
    const session = 1 + pick(SESSIONS);
    const row = newJob({ ...cost, pid: id, session, queuedAt: wall, queuedAwake: awake });
    const unstarted = { startedAt: null, startedAwake: null, command: null, container: null };
    const task = `task ${id}`;
    queue.waiting.push({ ...row, ...unstarted, id, task, line: task, commandId: task });
    queue.poll(id, MACHINE, now());
  };
  const askAll = () => {
    for (const job of queue.waiting.toSorted(() => pick(3) - 1)) queue.poll(job.id, MACHINE, now());
  };
  for (let n = 0; n < SESSIONS; n++) arrive();
  let doubles = 0;
  /** The session served last, and those that waited then. */
  let last = { session: 0, others: new Set<number>() };
  for (let turn = 0; turn < TURNS; turn++) {
    off = calendar(turn, pick);
    for (let n = pick(1 + ARRIVALS); n > 0; n--) arrive();
    askAll();
    elapsed += SECOND;
    queue.running = [];
    askAll();
    const [started] = queue.running;
    if (!started) continue;
    const { session } = started;
    if (session === last.session && last.others.size > 0) doubles++;
    const others = queue.waiting.map((job) => job.session).filter((one) => one !== session);
    last = { session, others: new Set(others) };
  }
  return doubles;
}

test.each<[string, Calendar]>([
  ["the calendar goes on", () => 0],
  ["it is two hours ahead, then corrected", (turn) => (turn >= 20 && turn < 40 ? 2 * HOUR : 0)],
  ["it steps by seconds, either way", (_, pick) => (pick(11) - 5) * SECOND],
  ["it steps by hours, either way", (_, pick) => (pick(7) - 3) * HOUR],
])("no session goes twice before one that waited already, when %s", (_, calendar) => {
  const doubles = Array.from({ length: SEEDS }, (_, seed) => doubleTurns(seed + 1, calendar));
  expect(doubles.filter((count) => count > 0)).toEqual([]);
});
