import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { thisProcess } from "../../src/adapters/processes.ts";
import { type NewJob, QueueStore } from "../../src/adapters/queue-store.ts";
import { type Place, waitForTurn } from "../../src/app/wait-for-turn.ts";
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
  other.transaction(() => other.start(other.add(large), "large", 1000, Date.now()));

  const store = new QueueStore(path);
  const said: string[] = [];
  const turn = waitForTurn(
    { job: large, parent: undefined, fresh: false },
    { store, stopped: new Promise(() => {}), say: (text) => said.push(text), describe: words },
  );
  await until(() => said.length === 1);
  expect(JSON.parse(said[0] ?? "")).toMatchObject({ place: 1, of: 1, lane: "large", cost: 1000 });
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
  const before = Date.now();
  const turn = await waitForTurn(
    { job: job({ defaultCost: 0.1 }), parent: undefined, fresh: false },
    { store, stopped: new Promise(() => {}), say: () => {}, describe: words },
  );
  expect(turn).toMatchObject({ outcome: "started", lane: "small", cost: 0.1 });
  expect(turn.outcome === "started" && turn.startedAt).toBeGreaterThanOrEqual(before);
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
      waited: 0,
      ran: 40_000,
      peak: 3,
      estimate: 3,
    },
    Date.now(),
  );
  store.savePass("content", Date.now());
  const queuedAt = Date.now() - 250;
  const turn = await waitForTurn(
    { job: job({ content: "content", queuedAt }), parent: undefined, fresh: false },
    { store, stopped: new Promise(() => {}), say: () => {}, describe: words },
  );
  expect(turn).toEqual({ outcome: "passed" });
  const [, kept] = store.finishedSince(0);
  expect(kept).toMatchObject({
    outcome: "kept",
    lane: "large",
    ran: 40_000,
    peak: null,
    estimate: 3,
  });
  expect(kept?.waited).toBeGreaterThanOrEqual(250);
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
  const queuedAt = Date.now() + 60_000;
  await waitForTurn(
    { job: job({ content: "content", queuedAt }), parent: undefined, fresh: false },
    { store, stopped: new Promise(() => {}), say: () => {}, describe: words },
  );
  expect(store.finishedSince(0)).toMatchObject([{ outcome: "kept", waited: 0 }]);
  store.close();
});
