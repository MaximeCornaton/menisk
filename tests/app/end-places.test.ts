import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  identitiesBelow,
  identityOf,
  processes,
  startTimes,
  thisProcess,
} from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { freePlaces, stopLeftBehind } from "../../src/app/end-places.ts";
import { descendantsOf, type ProcessIdentity } from "../../src/domain/processes.ts";
import { bun, parentOf, SH, WAIT } from "../children.ts";
import { until } from "../until.ts";

setDefaultTimeout(30_000);

const PATIENCE = { grace: 300, lastWait: 0 };
const KILLED = { pid: 2 ** 30, born: "before" };

let store: QueueStore;
let command: Bun.Subprocess<"ignore", "pipe">;
beforeEach(async () => {
  store = new QueueStore(":memory:");
  // Does not stop when asked.
  command = Bun.spawn(bun(`process.on("SIGTERM", () => {}); console.log("ready"); ${WAIT}`), {
    stdout: "pipe",
  });
  await command.stdout.getReader().read();
});
afterEach(async () => {
  store.close();
  command.kill("SIGKILL");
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

// The same rule on every system: a place belongs to the processes its `menisk run` saw below the command,
// by pid and start, once that `menisk run` is gone. What a launcher left behind lives on with a parent
// that has ended (macOS and Linux give it to init, Windows keeps the name of the dead one).
describe("what a command that ended leaves behind", () => {
  const LAUNCH =
    process.platform === "win32"
      ? ["cmd", "/c", "powershell -NoProfile -Command Start-Sleep 60"]
      : [SH, "-c", "sleep 60 & wait"];
  const started: Bun.Subprocess[] = [];
  afterEach(() => {
    for (const child of started.splice(0)) child.kill("SIGKILL");
  });
  const below = (pid: number) => descendantsOf(processes(), pid).map((one) => one.pid);
  const place = (given: Partial<Parameters<QueueStore["add"]>[0]>, tree: ProcessIdentity[]) => {
    const id = store.add({
      pid: KILLED.pid,
      born: KILLED.born,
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
      ...given,
    });
    store.start(id, "small", 1, Date.now() - 120_000);
    store.holdFor(id, tree[0] ?? KILLED);
    store.transaction(() => store.holdTree(id, tree));
  };

  /** A wrapper, its command, and what the command started: the wrapper and the command are then gone. */
  async function left() {
    const wrapper = Bun.spawn(
      bun(`Bun.spawn(${JSON.stringify(LAUNCH)}, { stdout: "ignore" }); ${WAIT}`),
      { stdout: "ignore" },
    );
    started.push(wrapper);
    const [command = 0, child = 0] = await until(() => {
      const found = below(wrapper.pid);
      return found.length >= 2 && found;
    });
    const tree = identitiesBelow(processes(), command);
    expect(tree.map(({ pid }) => pid)).toContain(child);
    // Windows closes the command with its wrapper; elsewhere the command is killed by hand.
    wrapper.kill("SIGKILL");
    if (process.platform !== "win32") process.kill(command, "SIGKILL");
    await until(() => !startTimes([wrapper.pid, command]).size);
    expect(startTimes([child]).has(child)).toBe(true);
    return { tree, child };
  }

  test("its place is held while a process it started lives, and freed when none does", async () => {
    const { tree, child } = await left();
    place({ timeout: 30 }, tree);
    freePlaces(store);
    expect(store.jobs()).toHaveLength(1);
    process.kill(child, "SIGKILL");
    await until(() => !startTimes([child]).has(child));
    freePlaces(store);
    expect(store.jobs()).toEqual([]);
  });

  test("past its limit, what it started is stopped, and only that", async () => {
    const { tree, child } = await left();
    const bystander = Bun.spawn(bun(WAIT), { stdout: "ignore" });
    started.push(bystander);
    place({}, tree);
    await stopLeftBehind(store, PATIENCE);
    await until(() => !startTimes([child]).has(child));
    expect(startTimes([bystander.pid]).has(bystander.pid)).toBe(true);
    freePlaces(store);
    expect(store.jobs()).toEqual([]);
  });

  test("the pid of an ended process, taken by another, holds nothing and stops nothing", async () => {
    // A later process took the pid of the command, and has a child of its own: neither belongs to the job.
    const taker = Bun.spawn(bun(parentOf(WAIT)), { stdout: "ignore" });
    started.push(taker);
    const [stranger = 0] = await until(() => {
      const found = below(taker.pid);
      return found.length === 1 && found;
    });
    place({}, [{ pid: taker.pid, born: "before" }]);
    await stopLeftBehind(store, PATIENCE);
    freePlaces(store);
    expect(store.jobs()).toEqual([]);
    expect(startTimes([taker.pid, stranger]).size).toBe(2);
  });
});
