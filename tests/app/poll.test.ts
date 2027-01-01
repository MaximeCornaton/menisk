import { afterEach, beforeEach, describe, expect, type Mock, spyOn, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import type { Sensed } from "../../src/adapters/machine.ts";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { identityOf, thisProcess } from "../../src/adapters/processes.ts";
import { openQueue } from "../../src/adapters/queue/queue-store.ts";
import * as endPlaces from "../../src/app/end-places.ts";
import { type Polled, poll } from "../../src/app/poll.ts";
import type { Reading } from "../../src/domain/awake.ts";
import { PATIENCE } from "../../src/domain/end-of-place.ts";
import type { Mode } from "../../src/domain/mode.ts";
import { present } from "../../src/domain/present.ts";
import type { ProcessIdentity } from "../../src/domain/processes.ts";
import { TURN_KEPT } from "../../src/domain/queue.ts";
import type { NewJob, StoredQueue } from "../../src/domain/stored-queue.ts";
import { holdRead } from "../adapters/holder.ts";
import {
  arrivalOf,
  at,
  type Coming,
  type CountingStore,
  countingStore,
  endRuns,
  GONE_RUN,
  HEAVY,
  inAct,
  newJob,
  readingAt,
  SENSED,
  simulatedProcess,
  storedJobs,
  testActs,
} from "../support.ts";

/** A job that fits beside another. */
const LIGHT = 1;

/** The clock of every process of a test: it moves only when told, so a look and its act are of one instant. */
let elapsed = 0;
let time: Mock<typeof clock.now>;
let folder: string;
let path: string;
let opened: CountingStore[] = [];

beforeEach(() => {
  elapsed = 0;
  time = spyOn(clock, "now").mockImplementation(() => readingAt(elapsed));
  folder = mkdtempSync(join(tmpdir(), "menisk-"));
  path = join(folder, "queue.db");
});
afterEach(async () => {
  for (const store of opened) store.close();
  opened = [];
  await endRuns();
  time.mockRestore();
  rmSync(folder, { recursive: true });
});

const aProcess = (): CountingStore => {
  const store = countingStore(path, simulatedProcess());
  opened.push(store);
  return store;
};

const rows = (store: StoredQueue) => inAct(store, () => storedJobs(store));
const bytes = () => readFileSync(path);

/** A row of the queue: its id, and the `menisk run` it is of. */
type Added = ProcessIdentity & { id: number };

/** Adds a job that waits, or runs when `running`, without counting as an act of a poll. */
function queued(given: Partial<NewJob>, running = false): Added {
  const store = openQueue(path, simulatedProcess());
  const job = newJob({ queuedAt: clock.now().wall, ...given });
  const id = inAct(store, () => {
    const added = store.jobs.add(job);
    if (running) store.jobs.start(added, job.defaultCost, clock.now());
    return added;
  });
  store.close();
  return { id, pid: job.pid, born: job.born };
}

/** One poll of the `menisk run` of a row, or of one that has none yet, ready to be made at the instant a test picks. */
async function readyPoll(
  store: StoredQueue,
  run: ProcessIdentity | undefined,
  coming: Coming = {},
  read: () => Sensed = () => SENSED,
  vacantSince?: Reading,
): Promise<() => Polled> {
  const arrival = await arrivalOf({ ...coming, run });
  const key = arrival.content?.key ?? null;
  const asking = { store, arrival, key, read, describe: () => "", vacantSince };
  return () => testActs().run("runPoll", (act) => poll(act, asking));
}

/** The same poll, made now. */
async function pollOf(...asked: Parameters<typeof readyPoll>): Promise<Polled> {
  return (await readyPoll(...asked))();
}

/** A queue where a heavy job runs and another waits, the refusal of the waiting one already written. */
async function blocked(): Promise<{ running: Added; waiting: Added; store: CountingStore }> {
  const running = queued({ defaultCost: HEAVY }, true);
  const waiting = queued({ defaultCost: HEAVY });
  const store = aProcess();
  await pollOf(store, waiting);
  store.writes = 0;
  return { running, waiting, store };
}

test("a poll with nothing to do takes no exclusive lock and leaves the file byte for byte", async () => {
  const { waiting, store } = await blocked();
  const before = bytes();
  expect(await pollOf(store, waiting)).toMatchObject({ outcome: "queued" });
  expect(store.writes).toBe(0);
  expect(bytes().equals(before)).toBeTrue();
});

test("a poll with nothing to do answers while another process reads", async () => {
  const { waiting, store } = await blocked();
  const reader = await holdRead(path);
  try {
    expect(await pollOf(store, waiting)).toMatchObject({ outcome: "queued" });
  } finally {
    await reader.release();
  }
});

test("a job whose run is gone is freed by the next poll, and its place is given", async () => {
  const dead = queued({ ...GONE_RUN, defaultCost: HEAVY }, true);
  const waiting = queued({ defaultCost: HEAVY });
  const store = aProcess();
  // Every reading of the clock is a later one: the row and the answer agree only if one reading made both.
  time.mockImplementation(() => readingAt(elapsed++));
  const polled = await pollOf(store, waiting);
  if (polled.outcome !== "started") throw new Error(`not started: ${polled.outcome}`);
  const after = rows(store);
  expect(after.map(({ id }) => id)).not.toContain(dead.id);
  expect(after).toMatchObject([{ id: waiting.id, startedAt: polled.started.wall }]);
});

test("a row of its pid born at another time is not its own: it enters anew", async () => {
  const { pid, born } = thisProcess();
  const other = queued({ pid, born: `${born}0`, defaultCost: LIGHT });
  const store = aProcess();
  expect(await pollOf(store, undefined)).toMatchObject({ outcome: "started" });
  expect(rows(store)).toMatchObject([{ pid, born }]);
  expect(rows(store).map(({ id }) => id)).not.toContain(other.id);
});

test("two waiters that both ask to act for one place: one starts", async () => {
  queued({ ...GONE_RUN, defaultCost: HEAVY }, true);
  const first = queued({ defaultCost: HEAVY, session: 1 });
  const second = queued({ defaultCost: HEAVY, session: 2 });
  const [one, other] = [aProcess(), aProcess()];
  // Both look before either acts. A poll reads the machine between its look and its act: the whole poll of the
  // first is made there, inside the poll of the second.
  const firstPolls = await readyPoll(one, first);
  const between: Polled[] = [];
  const later = await pollOf(other, second, {}, () => {
    between.push(firstPolls());
    return SENSED;
  });
  expect([one.writes, other.writes]).toEqual([1, 1]);
  expect([...between, later].map(({ outcome }) => outcome)).toEqual(["started", "queued"]);
  expect(inAct(one, () => one.jobs.running()).map(({ id }) => id)).toEqual([first.id]);
});

test("an empty container frees its place by the poll that reads it empty", async () => {
  queued({ ...GONE_RUN, defaultCost: HEAVY }, true);
  const holder = aProcess();
  inAct(holder, () =>
    // A session no process is of: nothing is in it, long before the limit.
    holder.jobs.holdContainer({
      container: { kind: "session", id: GONE_RUN.pid, born: GONE_RUN.born },
      wrapper: GONE_RUN,
      command: GONE_RUN,
      startedAt: 1,
    }),
  );
  const waiting = queued({ defaultCost: HEAVY });
  expect(await pollOf(aProcess(), waiting)).toMatchObject({ outcome: "started" });
});

test("a job started by what survives a stop is inside the stopped job, until that stop is over", async () => {
  const survivor = Bun.spawn(["sleep", "60"], { detached: true });
  try {
    const found = [present(identityOf(survivor.pid), "identity of the survivor")];
    // Its run and its command are gone: the stop alone holds the row, and its place.
    const stopped = queued({ ...GONE_RUN, defaultCost: HEAVY }, true);
    const writer = aProcess();
    const stop = (killDue: Reading | null) =>
      inAct(writer, () => writer.jobs.keepStop(GONE_RUN, { asked: readingAt(0), killDue, found }));
    const started = () => pollOf(aProcess(), undefined, { parent: stopped.id, content: null });
    stop(null);
    expect(await started()).toMatchObject({ outcome: "inside" });
    stop(readingAt(0));
    elapsed = PATIENCE.lastWait;
    expect(await started()).toMatchObject({ outcome: "started" });
  } finally {
    survivor.kill("SIGKILL");
    await survivor.exited;
  }
});

test("a killed waiter ahead is not waited for", async () => {
  queued({ ...GONE_RUN, defaultCost: HEAVY });
  const waiting = queued({ defaultCost: HEAVY });
  expect(await pollOf(aProcess(), waiting)).toMatchObject({ outcome: "started" });
});

test("a killed waiter is deleted by a poll that has nothing else to write", async () => {
  const run = queued({ defaultCost: HEAVY }, true);
  const waiting = queued({ defaultCost: HEAVY });
  const store = aProcess();
  await pollOf(store, waiting);
  queued({ ...GONE_RUN, defaultCost: LIGHT });
  await pollOf(store, waiting);
  expect(rows(store).map((job) => job.id)).toEqual([run.id, waiting.id]);
});

test("a poll judges by the machine as it is once the sweep is done", async () => {
  // Under critical pressure a job waits for whatever runs to end.
  queued({ defaultCost: LIGHT }, true);
  const waiting = queued({ defaultCost: LIGHT });
  const store = aProcess();
  const order: string[] = [];
  const { sweep } = endPlaces;
  const sweeping = spyOn(endPlaces, "sweep").mockImplementation((...given) => {
    order.push("sweep");
    return sweep(...given);
  });
  const read = (): Sensed => {
    order.push("reading");
    return { ...SENSED, pressure: "critical" };
  };
  expect(await pollOf(store, waiting, {}, read)).toMatchObject({ outcome: "queued" });
  sweeping.mockRestore();
  expect(order).toEqual(["sweep", "reading"]);
});

test("a place freed between the look and the act is taken by that act", async () => {
  const running = queued({ defaultCost: HEAVY }, true);
  const waiting = queued({ defaultCost: HEAVY });
  const store = aProcess();
  const other = aProcess();
  // The look asks for the act to write the refusal; the running job ends before it.
  store.beforeWrite = () => inAct(other, () => other.jobs.remove(running.id));
  expect(await pollOf(store, waiting)).toMatchObject({ outcome: "started" });
});

test("a waiter whose queue file was deleted is told once, and its next poll finds a queue that answers", async () => {
  const { waiting, store } = await blocked();
  rmSync(path);
  await expect(pollOf(store, waiting)).rejects.toThrow(NoAnswer);
  // The look is the first act on the new file: it makes it, whatever it asked for.
  expect(await pollOf(store, waiting)).toMatchObject({ outcome: "started" });
});

describe("on a queue that did not move, the look asks for the act exactly when the act changes a row", () => {
  const CASES = 150;
  const MOST_JOBS = 6;
  const COSTS = [0.5, 2, 5, HEAVY, 1000];
  const CONTENTS = [null, "a", "b"];
  /** Past every delay a refusal is renewed or forgotten after, and short of it. */
  const LATER = [0, 1_000, 61_000, 700_000, 4_000_000];

  /** The first draws of a small seed are all close to nothing, so they are left out. */
  const WARM_UP = 3;

  /** A seeded source, so that a case that fails is the same case again. */
  function random(seed: number) {
    let state = seed;
    const next = () => {
      state = (state * 48_271) % 2_147_483_647;
      return state / 2_147_483_647;
    };
    for (let draws = 0; draws < WARM_UP; draws++) next();
    const below = (count: number) => Math.floor(next() * count);
    return {
      below,
      one: <T>(list: readonly T[]) => at(list, below(list.length)),
      chance: (part: number) => next() < part,
    };
  }

  test(`${CASES} queues`, async () => {
    const seen = { acted: 0, quiet: 0 };
    for (let seed = 1; seed <= CASES; seed++) {
      rmSync(path, { force: true });
      const draw = random(seed);
      const added = Array.from({ length: draw.below(MOST_JOBS) }, () =>
        queued(
          {
            ...(draw.chance(0.15) ? GONE_RUN : {}),
            defaultCost: draw.one(COSTS),
            session: 1 + draw.below(3),
            priority: draw.chance(0.1),
            content: draw.one(CONTENTS),
          },
          draw.chance(0.4),
        ),
      );
      const store = aProcess();
      // Some polls first, so that refusals are written.
      for (const one of added.filter(() => draw.chance(0.8))) {
        if (inAct(store, () => store.jobs.waiting()).some((job) => job.id === one.id))
          await pollOf(store, one);
      }
      elapsed += draw.one(LATER);
      const waiting = inAct(store, () => store.jobs.waiting());
      const asker = draw.chance(0.8) && waiting.length > 0 ? draw.one(waiting) : undefined;
      const running = inAct(store, () => store.jobs.running()).map((job) => job.id);
      const coming = {
        parent: draw.chance(0.3) ? running[draw.below(running.length)] : undefined,
        content: draw.one(CONTENTS),
      };
      store.writes = 0;
      const before = bytes();
      await pollOf(store, asker, coming);
      const changed = !bytes().equals(before);
      expect({ seed, acted: store.writes }).toEqual({ seed, acted: changed ? 1 : 0 });
      seen[changed ? "acted" : "quiet"] += 1;
      store.close();
      opened = opened.filter((one) => one !== store);
      await endRuns();
    }
    // Both sides of the property are met, or it proves nothing.
    expect({ ...seen, both: Math.min(seen.acted, seen.quiet) > CASES / 10 }).toMatchObject({
      both: true,
    });
  });
});

/** Keeps a mode in the queue, as another process would, without counting as an act of a poll. */
function choose(mode: Mode): void {
  const store = openQueue(path, simulatedProcess());
  inAct(store, () => store.mode.chooseMode(mode, clock.now().wall));
  store.close();
}

/** Beside a heavy job, one that only the memory of `full` holds on the 16 GB of these tests. */
const beside = () => {
  queued({ defaultCost: HEAVY }, true);
  return queued({ defaultCost: 4 });
};

test.each([
  ["balanced", "full", "started"],
  ["full", "balanced", "queued"],
] as const)(
  "a mode that turns from %s to %s after the first look is the one judged",
  async (before, after, outcome) => {
    const waiting = beside();
    choose(before);
    let readings = 0;
    // The machine is read once, between the first look and the act.
    const read = () => {
      if (++readings === 1) choose(after);
      return SENSED;
    };
    expect(await pollOf(aProcess(), waiting, {}, read)).toMatchObject({ outcome });
    expect(readings).toBe(1);
  },
);

test("a job that waits takes the mode chosen since, at its next poll", async () => {
  const waiting = beside();
  const store = aProcess();
  expect(await pollOf(store, waiting)).toMatchObject({ outcome: "queued" });
  choose("full");
  expect(await pollOf(store, waiting)).toMatchObject({ outcome: "started" });
});

test("jobs booked above what balanced gives keep running: only new starts are refused", async () => {
  choose("full");
  const running = [queued({ defaultCost: 6 }, true), queued({ defaultCost: 6 }, true)];
  const waiting = queued({ defaultCost: 3 });
  choose("balanced");
  const store = aProcess();
  expect(await pollOf(store, waiting)).toMatchObject({ outcome: "queued" });
  expect(rows(store).map(({ id, startedAt }) => [id, startedAt === null])).toEqual([
    ...running.map(({ id }) => [id, false]),
    [waiting.id, true],
  ]);
});

test("a system that kills starts nothing on the memory of a stored full", async () => {
  const waiting = beside();
  choose("full");
  const read = () => ({ ...SENSED, lendsMemory: false });
  expect(await pollOf(aProcess(), waiting, {}, read)).toMatchObject({ outcome: "queued" });
});

test("short of memory, full starts nothing beside a heavy job that leaves no room", async () => {
  const waiting = beside();
  choose("full");
  const read = () => ({ ...SENSED, pressure: "warning" }) as const;
  expect(await pollOf(aProcess(), waiting, {}, read)).toMatchObject({ outcome: "queued" });
});

test("of two jobs that have seen a turn not taken, one starts: the other then finds it running", async () => {
  queued({ defaultCost: HEAVY });
  const second = queued({ defaultCost: HEAVY, session: 2 });
  const third = queued({ defaultCost: HEAVY, session: 3 });
  const seen = readingAt(-TURN_KEPT);
  const polls = [second, third].map((run) => readyPoll(aProcess(), run, {}, undefined, seen));
  const [one, two] = await Promise.all(polls);
  expect(one?.()).toMatchObject({ outcome: "started" });
  expect(two?.()).toMatchObject({ outcome: "queued", vacantSince: undefined });
});
