import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { launch } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { supervise } from "../../src/app/supervise.ts";
import { treeRecorder } from "../../src/app/tree-recorder.ts";
import { PATIENCE } from "../../src/domain/end-of-place.ts";
import type { ProcessIdentity } from "../../src/domain/processes.ts";
import { bun, parentOf, WAIT } from "../children.ts";
import { until } from "../until.ts";

setDefaultTimeout(30_000);

let store: QueueStore;
let id: number;
beforeEach(() => {
  store = new QueueStore(":memory:");
  id = store.add({
    pid: 1,
    born: "then",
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
});
afterEach(() => store.close());

const one = (pid: number): ProcessIdentity => ({ pid, born: `start of ${pid}` });
const kept = () => store.transaction(() => store.jobs()[0]?.tree ?? []);

test("keeps the processes of the job, and replaces them by those that live when one is new", () => {
  const record = treeRecorder(store, id);
  record([one(10), one(11)]);
  expect(kept()).toEqual([one(10), one(11)]);
  record([one(10), one(12)]);
  expect(kept()).toEqual([one(10), one(12)]);
});

test("writes nothing when nothing is new: a process that ended is no reason to write", () => {
  let writes = 0;
  const transaction = store.transaction.bind(store);
  store.transaction = (work) => {
    writes++;
    return transaction(work);
  };
  const record = treeRecorder(store, id);
  record([one(10), one(11)]);
  record([one(10)]);
  record([one(11), one(10)]);
  expect(writes).toBe(1);
});

test("a pid given again is a new process: it is written", () => {
  const record = treeRecorder(store, id);
  record([one(10)]);
  record([{ pid: 10, born: "another start" }]);
  expect(kept()).toEqual([{ pid: 10, born: "another start" }]);
});

test("a queue that is busy is tried again at the next look, not lost", () => {
  const transaction = store.transaction.bind(store);
  let busy = true;
  store.transaction = (work) => {
    if (busy) throw new NoAnswer("the queue is busy");
    return transaction(work);
  };
  const record = treeRecorder(store, id);
  record([one(10)]);
  busy = false;
  record([one(10)]);
  expect(kept()).toEqual([one(10)]);
});

test("supervise tells what lives below its command at each look", async () => {
  const child = launch(bun(parentOf(WAIT)), process.env);
  const seen: ProcessIdentity[][] = [];
  let stop = () => {};
  const stopped = new Promise<void>((resolve) => {
    stop = resolve;
  });
  const result = supervise(child, 1, stopped, PATIENCE, (tree) => seen.push([...tree]));
  await until(() => seen.some((tree) => tree.length === 2));
  stop();
  await result;
  const tree = seen.find((one) => one.length === 2) ?? [];
  expect(tree[0]?.pid).toBe(child.pid);
});
