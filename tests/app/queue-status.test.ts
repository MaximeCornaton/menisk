import { afterEach, beforeEach, expect, test } from "bun:test";
import { identityOf } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { seenView } from "../../src/app/queue-status.ts";

let store: QueueStore;
beforeEach(() => {
  store = new QueueStore(":memory:");
});
afterEach(() => store.close());

const own = identityOf(process.pid);
const queue = (queuedAt: number) =>
  store.add({
    pid: process.pid,
    born: own?.born ?? "",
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
    queuedAt,
  });

test("no duration is ever negative, whatever another process wrote or the clock did", () => {
  const ahead = Date.now() + 5_000;
  queue(ahead);
  const running = queue(ahead);
  store.start(running, 1, ahead);
  const lanes = seenView(store).status.lanes;
  const jobs = lanes.flatMap((lane) => [...lane.running, ...lane.waiting]);
  expect(jobs.length).toBeGreaterThan(0);
  for (const job of jobs) {
    expect(job.waited).toBeGreaterThanOrEqual(0);
    if ("ran" in job) expect(job.ran).toBeGreaterThanOrEqual(0);
  }
});
