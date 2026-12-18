import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { identityOf, thisProcess } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { freePlaces, stopLeftBehind, watchContainers } from "../../src/app/end-places.ts";
import type { ProcessIdentity } from "../../src/domain/processes.ts";
import { until } from "../until.ts";

setDefaultTimeout(30_000);

const PATIENCE = { grace: 300, lastWait: 0 };
const KILLED = { pid: 2 ** 30, born: "before" };

let store: QueueStore;
let command: Bun.Subprocess<"ignore", "pipe">;
beforeEach(async () => {
  store = new QueueStore(":memory:");
  // Does not stop when asked.
  command = Bun.spawn(
    ["/bin/sh", "-c", "trap '' TERM; sleep 300 & echo ready; while true; do sleep 0.1; done"],
    { detached: true },
  );
  await command.stdout.getReader().read();
});
afterEach(async () => {
  store.close();
  try {
    process.kill(-command.pid, "SIGKILL");
  } catch {
    // Gone already.
  }
  await command.exited;
});

const lives = () => identityOf(command.pid) !== undefined;

/** A job of one minute, started two minutes ago. */
function pastItsLimit(wrapper: ProcessIdentity, born = identityOf(command.pid)?.born ?? ""): void {
  const id = store.add({
    ...wrapper,
    session: 1,
    class: "other",
    task: "task",
    line: "command",
    folder: "/",
    content: null,
    priority: false,
    defaultCost: 1,
    givenCost: null,
    timeout: 1,
    queuedAt: 0,
  });
  store.start(id, "small", 1, Date.now() - 120_000);
  store.holdFor(id, { pid: command.pid, born });
}

test("a command left behind by a killed wrapper is forced to stop at its limit", async () => {
  pastItsLimit(KILLED);
  await stopLeftBehind(store, PATIENCE);
  await until(() => !lives());
  freePlaces(store);
  expect(store.jobs()).toEqual([]);
});

test("its place ends even when nothing stops it", () => {
  pastItsLimit(KILLED);
  freePlaces(store);
  expect(lives()).toBe(true);
  expect(store.jobs()).toEqual([]);
});

test("a wrapper that lives keeps its place and its command, whatever the clock says", async () => {
  pastItsLimit(thisProcess());
  await stopLeftBehind(store, PATIENCE);
  freePlaces(store);
  expect(lives()).toBe(true);
  expect(store.running()).toHaveLength(1);
});

test("another process with the pid of the command is left alone", async () => {
  pastItsLimit(KILLED, "before");
  await stopLeftBehind(store, PATIENCE);
  freePlaces(store);
  expect(lives()).toBe(true);
  expect(store.jobs()).toEqual([]);
});

describe("a job with a container", () => {
  const container = { kind: "session" as const, id: 0, born: "" };

  /** Its command is the process of the test, its guard is the command: started two minutes ago. */
  function withContainer(ageMs: number, own: ProcessIdentity = KILLED) {
    const born = identityOf(command.pid)?.born ?? "";
    const id = store.add({
      ...own,
      session: 1,
      class: "other",
      task: "task",
      line: "command",
      folder: "/",
      content: null,
      priority: false,
      defaultCost: 1,
      givenCost: null,
      timeout: 1,
      queuedAt: 0,
    });
    store.start(id, "small", 1, Date.now() - ageMs);
    store.holdFor(id, KILLED);
    // The leader is the process the test started: its session is that of this test, not its own.
    store.holdContainer(id, {
      container: { ...container, id: command.pid, born },
      wrapper: own,
      command: KILLED,
      startedAt: Date.now(),
    });
    return id;
  }

  test("is not left behind by the sweep of commands: its own stop, below, names its session", async () => {
    withContainer(120_000);
    await stopLeftBehind(store, PATIENCE);
    expect(lives()).toBe(true);
  });

  test("is only read when its wrapper and its guard are both gone", async () => {
    withContainer(1, thisProcess());
    expect([...(await watchContainers(store)).entries()]).toEqual([]);
    store.close();
    store = new QueueStore(":memory:");
    const id = withContainer(1);
    expect([...(await watchContainers(store)).keys()]).toEqual([id]);
  });

  test("holds what cannot be read: not told is not none", async () => {
    const id = withContainer(1);
    const unreadable = () => {
      throw new NoAnswer("not told");
    };
    expect([...(await watchContainers(store, unreadable)).entries()]).toEqual([[id, true]]);
  });

  test("holds its place while it has members, even without the process that watched it", async () => {
    const id = withContainer(70_000);
    freePlaces(store, await watchContainers(store));
    expect(store.jobs().map((one) => one.id)).toEqual([id]);
  });

  test("a job that was not read holds its place, as one that cannot be read does", () => {
    const id = withContainer(70_000);
    freePlaces(store);
    expect(store.jobs().map((one) => one.id)).toEqual([id]);
  });

  test("ends when its members are gone, or when what holds it has waited for long enough", async () => {
    const id = withContainer(70_000);
    freePlaces(store, new Map([[id, false]]));
    expect(store.jobs()).toEqual([]);
    withContainer(120_000);
    freePlaces(store, new Map([[2, true]]));
    expect(store.jobs()).toEqual([]);
  });

  test("is stopped with what it holds once its limit and the last wait have passed, and its place frees", async () => {
    withContainer(120_000);
    const held = await watchContainers(store, undefined, undefined, PATIENCE);
    // The leader has a session of its own, and ignores TERM: it is forced after the grace.
    await until(() => !lives());
    freePlaces(store, held);
    expect(store.jobs()).toEqual([]);
  });

  test("is not stopped before that: its limit may be far, its members still serve", async () => {
    withContainer(70_000);
    await watchContainers(store, undefined, undefined, PATIENCE);
    expect(lives()).toBe(true);
  });

  test("is not stopped when what holds it cannot be read: a stop names only what it saw", async () => {
    withContainer(120_000);
    const unreadable = () => {
      throw new NoAnswer("not told");
    };
    const stopped: number[] = [];
    await watchContainers(store, unreadable, async (one) => void stopped.push(one.id), PATIENCE);
    expect(stopped).toEqual([]);
    expect(lives()).toBe(true);
  });
});
