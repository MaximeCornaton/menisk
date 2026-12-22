import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { identityOf, thisProcess } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { freePlaces, stopLeftBehind, watchContainers } from "../../src/app/end-places.ts";
import { seenView } from "../../src/app/queue-status.ts";
import type { Reading } from "../../src/domain/awake.ts";
import type { ProcessIdentity } from "../../src/domain/processes.ts";
import { MINUTE } from "../../src/domain/rule.ts";
import { bun, WAIT } from "../children.ts";
import { onWindows } from "../platform.ts";
import { ORIGIN, readingAgo, readingAt, readingSlept } from "../support.ts";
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
    onWindows
      ? bun(`process.on("SIGTERM", () => {}); console.log("ready"); ${WAIT}`)
      : ["/bin/sh", "-c", "trap '' TERM; sleep 300 & echo ready; while true; do sleep 0.1; done"],
    { detached: !onWindows, stdout: "pipe" },
  );
  await command.stdout.getReader().read();
});
afterEach(async () => {
  store.close();
  try {
    process.kill(onWindows ? command.pid : -command.pid, "SIGKILL");
  } catch {
    // Gone already.
  }
  await command.exited;
});

const lives = () => identityOf(command.pid) !== undefined;

/** A job of one minute, started two minutes ago. */
function pastItsLimit(
  wrapper: ProcessIdentity,
  born = identityOf(command.pid)?.born ?? "",
  started: Reading = readingAgo(120_000),
  into = store,
): void {
  const id = into.add({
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
    queuedAt: ORIGIN.wall,
    queuedAwake: ORIGIN.awake,
  });
  into.start(id, 1, started);
  into.holdFor(id, { pid: command.pid, born });
}

test("a command left behind by a killed wrapper is forced to stop at its limit", async () => {
  pastItsLimit(KILLED);
  await stopLeftBehind(store, PATIENCE);
  await until(() => !lives());
  freePlaces(store);
  expect(store.jobs()).toEqual([]);
});

test("a command is left alone while the machine has not run its limit, whatever the calendar says", async () => {
  // Twenty minutes by the calendar, thirty seconds awake: the machine slept.
  pastItsLimit(KILLED, undefined, readingSlept(20 * MINUTE, 30_000));
  await stopLeftBehind(store, PATIENCE);
  freePlaces(store);
  expect(lives()).toBe(true);
  expect(store.running()).toHaveLength(1);
});

/** A job that an older menisk started has no awake stamp: the sweep reads the calendar, as it did. */
describe("a job that an older menisk started, with no awake stamp", () => {
  async function sweptAfter(startedAgo: number) {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    try {
      const path = join(folder, "queue.db");
      const filed = new QueueStore(path);
      pastItsLimit(KILLED, undefined, readingAgo(startedAgo), filed);
      const db = new Database(path);
      db.run("update job set started_awake = null");
      db.close();
      await stopLeftBehind(filed, PATIENCE);
      freePlaces(filed);
      const left = filed.jobs();
      filed.close();
      return left;
    } finally {
      rmSync(folder, { recursive: true });
    }
  }

  test("has its place freed and its command stopped once the calendar says its limit has passed", async () => {
    expect(await sweptAfter(2 * MINUTE)).toEqual([]);
    await until(() => !lives());
  });

  test("is left alone before: the missing stamp is not an end", async () => {
    expect(await sweptAfter(30_000)).toHaveLength(1);
    expect(lives()).toBe(true);
  });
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

// Sessions are a POSIX container: Windows keeps none yet.
describe.skipIf(onWindows)("a job with a container", () => {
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
      queuedAt: ORIGIN.wall,
      queuedAwake: ORIGIN.awake,
    });
    store.start(id, 1, readingAgo(ageMs));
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
    expect([...(await watchContainers(store, unreadable)).entries()]).toEqual([[id, "unread"]]);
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
    freePlaces(store, new Map([[id, "empty" as const]]));
    expect(store.jobs()).toEqual([]);
    withContainer(120_000);
    freePlaces(store, new Map([[2, "holds" as const]]));
    expect(store.jobs()).toEqual([]);
  });

  test("is stopped in two steps by two sweeps, none waiting: TERM, then KILL once the grace has passed", async () => {
    const id = withContainer(120_000);
    const steps: boolean[] = [];
    const record = async (_c: unknown, _w: unknown, force: boolean) => void steps.push(force);
    const grace = { grace: 200, lastWait: 0 };
    const started = Date.now();
    let held = await watchContainers(store, undefined, record, grace);
    expect(Date.now() - started).toBeLessThan(150);
    expect(steps).toEqual([false]);
    // Its place waits for the force: freeing it now would lose the second step.
    freePlaces(store, held);
    expect(store.jobs().map((one) => one.id)).toEqual([id]);
    // Too soon: nothing.
    await watchContainers(store, undefined, record, grace);
    expect(steps).toEqual([false]);
    await Bun.sleep(250);
    held = await watchContainers(store, undefined, record, grace);
    expect(steps).toEqual([false, true]);
    await watchContainers(store, undefined, record, grace);
    expect(steps).toEqual([false, true]);
    freePlaces(store, held);
    expect(store.jobs()).toEqual([]);
  });

  test("is stopped by one sweeper only, whoever asks at the same time", async () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-claim-"));
    try {
      const path = join(folder, "queue.db");
      const a = new QueueStore(path);
      const b = new QueueStore(path);
      const id = a.transaction(() =>
        a.add({
          ...KILLED,
          session: 1,
          class: "other",
          task: "t",
          line: "l",
          folder: "/",
          content: null,
          priority: false,
          defaultCost: 1,
          givenCost: null,
          timeout: 1,
          queuedAt: ORIGIN.wall,
          queuedAwake: ORIGIN.awake,
        }),
      );
      const claims = await Promise.all(
        [a, b, a, b].map((one) =>
          Promise.resolve().then(() =>
            one.transaction(() => one.claimStop(id, readingAt(1000), 10)),
          ),
        ),
      );
      expect(claims.filter((claim) => claim === "term")).toHaveLength(1);
      expect(claims.filter((claim) => claim === undefined)).toHaveLength(3);
      expect(a.transaction(() => a.claimStop(id, readingAt(1005), 10))).toBeUndefined();
      expect(b.transaction(() => b.claimStop(id, readingAt(1010), 10))).toBe("kill");
      expect(a.transaction(() => a.claimStop(id, readingAt(5000), 10))).toBeUndefined();
      a.close();
      b.close();
    } finally {
      rmSync(folder, { recursive: true });
    }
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

  test("is abandoned when its members were read and its limit and last wait have passed, never when unread", () => {
    const id = withContainer(120_000);
    const holds = () => [1];
    const unread = () => {
      throw new NoAnswer("not told");
    };
    const seen = (members: typeof holds) => seenView(store, members).running;
    expect(seen(holds).map((job) => [job.stranded, job.counted])).toEqual([["abandoned", false]]);
    expect(seen(unread).map((job) => [job.stranded, job.counted])).toEqual([
      ["cannot be read", false],
    ]);
    expect(seen(() => [])).toEqual([]);
    expect(store.jobs().map((one) => one.id)).toEqual([id]);
  });
});
