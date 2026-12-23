import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { thisProcess } from "../../src/adapters/processes.ts";
import { type NewJob, QueueStore } from "../../src/adapters/queue-store.ts";
import { type Place, waitForTurn } from "../../src/app/wait-for-turn.ts";
import { parseJson } from "../../src/domain/json.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import type { Machine, Pressure } from "../../src/domain/queue.ts";
import { awakeOf, readingAgo, spanOf } from "../support.ts";
import { until } from "../until.ts";

// A turn is asked every 2 seconds.
setDefaultTimeout(30_000);

/** Fails the first time it is asked, as a busy database does. */
class FailsOnce extends QueueStore {
  #problem: Error | undefined;

  constructor(problem: Error) {
    super(":memory:");
    this.#problem = problem;
  }

  override transaction<T>(work: () => T): T {
    const problem = this.#problem;
    this.#problem = undefined;
    if (problem) throw problem;
    return super.transaction(work);
  }
}

const job = (given: Partial<NewJob> = {}): NewJob => ({
  ...thisProcess(),
  session: 1,
  class: "other",
  task: "task",
  line: "true",
  folder: "/",
  content: null,
  priority: false,
  defaultCost: 1,
  givenCost: null,
  timeout: 1,
  queuedAt: Date.now(),
  queuedAwake: clock.now().awake,
  ...given,
});

/** What the place of a job is said as: the words are the renderer's, the facts are the queue's. */
const words = (place: Place) => JSON.stringify(place);

function wait(store: QueueStore, said: string[], stopped = new Promise<NodeJS.Signals>(() => {})) {
  const waiting = { store, stopped, say: (text: string) => said.push(text), describe: words };
  return waitForTurn({ job: job(), parent: undefined, fresh: false }, waiting);
}

test("a turn without an answer is said, then asked again", async () => {
  const said: string[] = [];
  const turn = await wait(new FailsOnce(new NoAnswer("the queue is busy")), said);
  expect(turn.outcome).toBe("started");
  expect(said).toEqual(["the queue is busy, trying again"]);
});

test.each(["its row", "the whole database"])("a waiter arrives again without %s", async (lost) => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const path = join(folder, "queue.db");
  const other = new QueueStore(path);
  // Neither fits beside the other.
  const large = job({ defaultCost: 1000 });
  other.transaction(() => other.start(other.add(large), 1000, clock.now()));

  const store = new QueueStore(path);
  const said: string[] = [];
  const turn = waitForTurn(
    { job: large, parent: undefined, fresh: false },
    { store, stopped: new Promise(() => {}), say: (text) => said.push(text), describe: words },
  );
  await until(() => said.length === 1);
  expect(parseJson(said[0] ?? "")).toMatchObject({ place: 1, of: 1, lane: "large", cost: 1000 });
  const [first] = other.transaction(() => other.waiting());
  if (lost === "its row") {
    other.transaction(() => {
      for (const { id } of other.jobs()) other.remove(id);
    });
  } else {
    rmSync(path);
  }

  expect(await turn).toMatchObject({ outcome: "started" });
  const running = store.transaction(() => store.running());
  expect(running).toMatchObject([{ startedAt: expect.any(Number), cost: 1000 }]);
  expect(running[0]?.id).toBeGreaterThan(first?.id ?? Number.POSITIVE_INFINITY);
  for (const one of [store, other]) one.close();
  rmSync(folder, { recursive: true });
});

describe("a job that arrives behind others that have not asked yet", () => {
  const machine = (pressure: Pressure): Machine => ({
    capacity: capacityOf({ memory: 16, cores: 10 }),
    pressure,
  });

  /** Arrives behind jobs of these costs, each of its own session, and gives up at the first wait. */
  async function arriveBehind(costs: number[], cost: number, pressure: Pressure = "normal") {
    const store = new QueueStore(":memory:");
    store.transaction(() => {
      for (const [n, defaultCost] of costs.entries()) {
        store.add(job({ defaultCost, session: 2 + n }));
      }
    });
    const said: string[] = [];
    const first = Promise.withResolvers<NodeJS.Signals>();
    const say = (text: string) => {
      said.push(text);
      first.resolve("SIGTERM");
    };
    const turn = await waitForTurn(
      { job: job({ defaultCost: cost }), parent: undefined, fresh: false },
      { store, stopped: first.promise, say, describe: words },
      () => machine(pressure),
    );
    const started = store.transaction(() => store.running()).map((one) => one.cost);
    store.close();
    return { turn, started, said: said.map((text) => parseJson(text)) };
  }

  test("starts at once when all of them fit together", async () => {
    const { turn, started } = await arriveBehind([4], 3);
    expect(turn).toMatchObject({ outcome: "started", lane: "large", cost: 3 });
    expect(started).toEqual([3]);
  });

  test("waits when their places are all there is, though nothing runs", async () => {
    const { turn, started, said } = await arriveBehind([4, 4], 3);
    expect(turn).toEqual({ outcome: "stopped" });
    expect(started).toEqual([]);
    // The same figure serve weighs it by: 4 + 4 + 3 against the 10 GB of the lane.
    expect(said).toMatchObject([
      {
        place: 3,
        of: 3,
        lane: "large",
        cost: 3,
        standing: { kind: "head", reason: { why: "memory", gb: 1 } },
      },
    ]);
  });

  test("waits behind the first of its lane, and says the reason of that one, not as its own", async () => {
    // 4 GB starts, 11 GB needs more than the lane of 10 GB holds and waits for it to be empty, and it is third.
    const { turn, said } = await arriveBehind([4, 11], 3);
    expect(turn).toEqual({ outcome: "stopped" });
    expect(said).toMatchObject([
      { place: 3, of: 3, standing: { kind: "behind", ahead: { why: "alone", big: "itself" } } },
    ]);
  });

  test("waits when the machine is short of memory", async () => {
    const { turn, said } = await arriveBehind([4], 3, "warning");
    expect(turn).toEqual({ outcome: "stopped" });
    expect(said).toMatchObject([
      { place: 2, of: 2, standing: { kind: "head", reason: { why: "short of memory" } } },
    ]);
  });

  test("waits for the job that starts first when the machine is out of memory", async () => {
    const { turn, said } = await arriveBehind([4], 3, "critical");
    expect(turn).toEqual({ outcome: "stopped" });
    expect(said).toMatchObject([
      { place: 2, of: 2, standing: { kind: "head", reason: { why: "out of memory" } } },
    ]);
  });
});

test("a waiter whose row is not among the waiting ones says so, and is not taken for one that waits", async () => {
  /** Reads the queue right once, then loses the row of the waiter for one reading. */
  class LosesItsRow extends QueueStore {
    #reads = 0;
    override waiting(): ReturnType<QueueStore["waiting"]> {
      this.#reads += 1;
      return this.#reads === 2 ? [] : super.waiting();
    }
  }
  const store = new LosesItsRow(":memory:");
  // Something runs that takes the lane, so the waiter waits.
  store.transaction(() => store.start(store.add(job({ defaultCost: 1000 })), 1000, clock.now()));
  const said: string[] = [];
  const stopped = Promise.withResolvers<NodeJS.Signals>();
  const turn = await waitForTurn(
    { job: job({ defaultCost: 1000 }), parent: undefined, fresh: false },
    {
      store,
      stopped: stopped.promise,
      say: (text) => {
        said.push(text);
        if (said.length === 2) stopped.resolve("SIGTERM");
      },
      describe: words,
    },
  );
  expect(turn).toEqual({ outcome: "stopped" });
  expect(parseJson(said[0] ?? "")).toMatchObject({ place: 1, of: 1 });
  expect(said[1]).toBe("its place in the queue is gone, trying again");
});

test("a job that starts before an older one of its session leaves it the turn", async () => {
  const store = new QueueStore(":memory:");
  store.transaction(() => {
    store.add(job({ defaultCost: 0.1 }));
    store.serve("small", 1, 5);
  });
  const ask = () =>
    waitForTurn(
      { job: job({ defaultCost: 0.1 }), parent: undefined, fresh: false },
      { store, stopped: new Promise(() => {}), say: () => {}, describe: words },
      () => ({ capacity: capacityOf({ memory: 16, cores: 10 }), pressure: "normal" }),
    );
  expect(await ask()).toMatchObject({ outcome: "started" });
  expect(store.servedAt("small", 1)).toBe(5);
  for (const { id } of store.waiting()) store.remove(id);
  expect(await ask()).toMatchObject({ outcome: "started" });
  expect(store.servedAt("small", 1)).toBeGreaterThan(5);
  store.close();
});

test("a stop is heard while nothing answers", async () => {
  const store = new FailsOnce(new NoAnswer("the queue is busy"));
  expect(await wait(store, [], Promise.resolve<NodeJS.Signals>("SIGTERM"))).toEqual({
    outcome: "stopped",
  });
});

test("a bug is not waited out", async () => {
  expect(wait(new FailsOnce(new Error("bug")), [])).rejects.toThrow("bug");
});

test("a started turn says its lane, its estimate and when it started", async () => {
  const store = new QueueStore(":memory:");
  const before = clock.now();
  const turn = await waitForTurn(
    { job: job({ defaultCost: 0.1 }), parent: undefined, fresh: false },
    { store, stopped: new Promise(() => {}), say: () => {}, describe: words },
  );
  expect(turn).toMatchObject({ outcome: "started", lane: "small", cost: 0.1 });
  expect(turn.outcome === "started" && turn.started.wall).toBeGreaterThanOrEqual(before.wall);
  expect(turn.outcome === "started" && turn.started.awake).toBeGreaterThanOrEqual(awakeOf(before));
  store.close();
});

test("a pass that answers leaves a kept entry in the transaction that reads it", async () => {
  const store = new QueueStore(":memory:");
  store.saveRun("task", { peak: 3, passed: true });
  store.remember(
    {
      task: "task",
      session: 1,
      class: "other",
      lane: "large",
      outcome: "passed",
      waited: spanOf(0),
      ran: spanOf(40_000_000, 40_000),
      peak: 3,
      estimate: 3,
    },
    Date.now(),
  );
  store.savePass("content", Date.now());
  const queued = readingAgo(250);
  const turn = await waitForTurn(
    {
      job: job({ content: "content", queuedAt: queued.wall, queuedAwake: queued.awake }),
      parent: undefined,
      fresh: false,
    },
    { store, stopped: new Promise(() => {}), say: () => {}, describe: words },
  );
  expect(turn).toEqual({ outcome: "passed" });
  const [, kept] = store.finishedSince(0);
  expect(kept).toMatchObject({
    outcome: "kept",
    lane: "large",
    ran: spanOf(40_000_000, 40_000),
    peak: null,
    estimate: 3,
  });
  expect(kept?.waited.wall).toBeGreaterThanOrEqual(250);
  expect(kept?.waited.awake).toBeGreaterThanOrEqual(250);
  expect(store.jobs()).toEqual([]);
  store.close();
});

test("a history that cannot be written is said, and the pass still answers", async () => {
  const store = new QueueStore(":memory:");
  store.savePass("content", Date.now());
  store.transaction(() => store.close);
  const said: string[] = [];
  const broken = Object.assign(store, {
    remember: () => {
      throw new Error("disk full");
    },
  });
  const turn = await waitForTurn(
    { job: job({ content: "content" }), parent: undefined, fresh: false },
    {
      store: broken,
      stopped: new Promise(() => {}),
      say: (text) => said.push(text),
      describe: words,
    },
  );
  expect(turn).toEqual({ outcome: "passed" });
  expect(said).toEqual(["the queue has not recorded this job in its history: disk full"]);
  store.close();
});

test("a clock set back never gives a negative wait", async () => {
  const store = new QueueStore(":memory:");
  store.savePass("content", Date.now());
  const queued = readingAgo(-60_000);
  await waitForTurn(
    {
      job: job({ content: "content", queuedAt: queued.wall, queuedAwake: queued.awake }),
      parent: undefined,
      fresh: false,
    },
    { store, stopped: new Promise(() => {}), say: () => {}, describe: words },
  );
  expect(store.finishedSince(0)).toMatchObject([{ outcome: "kept", waited: spanOf(0, null) }]);
  store.close();
});
