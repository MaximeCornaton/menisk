import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { identityOf, thisProcess } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { freePlaces, stopLeftBehind } from "../../src/app/end-places.ts";
import type { ProcessIdentity } from "../../src/domain/processes.ts";
import { bun, WAIT } from "../children.ts";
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
