import { afterEach, beforeEach, describe, expect, type Mock, spyOn, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { type NewJob, QueueStore } from "../../src/adapters/queue-store.ts";
import { decideAndApply, type Polled, poll } from "../../src/app/poll.ts";
import { lookAtQueue } from "../../src/app/queue-look.ts";
import { type Arrival, enterQueue } from "../../src/app/wait-for-turn.ts";
import type { Attempt } from "../../src/domain/acts.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import type { Machine } from "../../src/domain/queue.ts";
import { holdRead } from "../adapters/holder.ts";
import {
  at,
  GONE_RUN,
  identity,
  inAct,
  newJob,
  readingAt,
  simulatedProcess,
  storedJobs,
  testActs,
} from "../support.ts";

// A large lane of 10 GB.
const MACHINE: Machine = { capacity: capacityOf({ memory: 16, cores: 10 }), pressure: "normal" };
/** Two of these never run together. */
const HEAVY = 9.5;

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
afterEach(() => {
  for (const store of opened) store.close();
  opened = [];
  time.mockRestore();
  rmSync(folder, { recursive: true });
});

/** A process on the queue, that counts its exclusive acts and can be made to lag behind another before one. */
class CountingStore extends QueueStore {
  writes = 0;
  beforeWrite: (() => void) | undefined;

  override writeAct<T>(attempt: Attempt, work: () => T): T {
    this.writes += 1;
    this.beforeWrite?.();
    return super.writeAct(attempt, work);
  }
}

const aProcess = (): CountingStore => {
  const store = new CountingStore(path, simulatedProcess());
  opened.push(store);
  return store;
};

const rows = (store: QueueStore) => inAct(store, () => storedJobs(store));
const bytes = () => readFileSync(path);

/** Adds a job that waits, or runs when `running`, without counting as an act of a poll. */
function queued(given: Partial<NewJob>, running = false): number {
  const store = new QueueStore(path, simulatedProcess());
  const id = inAct(store, () => {
    const added = store.add(newJob({ queuedAt: clock.now().wall, ...given }));
    if (running) store.start(added, given.defaultCost ?? 1, clock.now());
    return added;
  });
  store.close();
  return id;
}

/** What a job that arrives says of itself: the job it was started by, and the files it is about. */
interface Coming {
  parent?: number | undefined;
  content?: string | null;
}

const arrivalOf = ({ parent, content }: Coming): Promise<Arrival> =>
  enterQueue({
    identity: identity(),
    givenCost: null,
    ofWrapper: false,
    parent,
    fresh: false,
    readContent: async () => (content ? { key: content, name: content } : undefined),
  });

/** One poll of the job `id`, as `menisk run` makes it. */
async function pollOf(
  store: QueueStore,
  id: number | undefined,
  coming: Coming = {},
): Promise<Polled> {
  const arrival = await arrivalOf(coming);
  const key = arrival.content?.key ?? null;
  const asking = { store, arrival, id, key, read: () => MACHINE, describe: () => "" };
  return testActs().run("runPoll", (act) => poll(act, asking));
}

/** A queue where a heavy job runs and another waits, the refusal of the waiting one already written. */
async function blocked(): Promise<{ running: number; waiting: number; store: CountingStore }> {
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
  expect(await pollOf(store, waiting)).toMatchObject({ outcome: "started" });
  expect(rows(store).map(({ id }) => id)).not.toContain(dead);
});

test("two waiters that both ask to act for one place: one starts", async () => {
  queued({ ...GONE_RUN, defaultCost: HEAVY }, true);
  const first = queued({ defaultCost: HEAVY, session: 1 });
  const second = queued({ defaultCost: HEAVY, session: 2 });
  const [one, other] = [aProcess(), aProcess()];
  // Both look before either acts: the first act yields only after the second look.
  const polled = await Promise.all([pollOf(one, first), pollOf(other, second)]);
  expect([one.writes, other.writes]).toEqual([1, 1]);
  expect(polled.map(({ outcome }) => outcome)).toEqual(["started", "queued"]);
  expect(inAct(one, () => one.running()).map(({ id }) => id)).toEqual([first]);
});

test("a place freed between the look and the act is taken by that act", async () => {
  const running = queued({ defaultCost: HEAVY }, true);
  const waiting = queued({ defaultCost: HEAVY });
  const store = aProcess();
  const other = aProcess();
  // The look asks for the act to write the refusal; the running job ends before it.
  store.beforeWrite = () => inAct(other, () => other.remove(running));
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
      const ids = Array.from({ length: draw.below(MOST_JOBS) }, () =>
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
      for (const id of ids.filter(() => draw.chance(0.8))) {
        inAct(store, () => {
          const look = lookAtQueue(store, MACHINE.capacity);
          if (look.state.waiting.some((job) => job.id === id))
            decideAndApply(store, look, { kind: "waiting", id }, new Map(), MACHINE);
        });
      }
      elapsed += draw.one(LATER);
      const waiting = inAct(store, () => store.waiting()).map(({ id }) => id);
      const id = draw.chance(0.8) && waiting.length > 0 ? draw.one(waiting) : undefined;
      const running = inAct(store, () => store.running()).map((job) => job.id);
      const coming = {
        parent: draw.chance(0.3) ? running[draw.below(running.length)] : undefined,
        content: draw.one(CONTENTS),
      };
      store.writes = 0;
      const before = bytes();
      await pollOf(store, id, coming);
      const changed = !bytes().equals(before);
      expect({ seed, acted: store.writes }).toEqual({ seed, acted: changed ? 1 : 0 });
      seen[changed ? "acted" : "quiet"] += 1;
      store.close();
      opened = opened.filter((one) => one !== store);
    }
    // Both sides of the property are met, or it proves nothing.
    expect({ ...seen, both: Math.min(seen.acted, seen.quiet) > CASES / 10 }).toMatchObject({
      both: true,
    });
  });
});
