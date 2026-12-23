import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import { Busy, NoAnswer } from "../../src/adapters/no-answer.ts";
import {
  BUSY_LATER,
  BUSY_NOW,
  openReading,
  QueueStore,
  type Remembered,
} from "../../src/adapters/queue-store.ts";
import { type Ending, endRun } from "../../src/app/run-job.ts";
import { blocking, whileBusy } from "../../src/app/while-busy.ts";
import { ACT_WAITS, type ActTable } from "../../src/domain/acts.ts";
import { holdLock } from "../adapters/holder.ts";
import { NO_STRAIN, simulatedProcess, spanOf, testActs, testClock } from "../support.ts";

setDefaultTimeout(60_000);

/** The budget of the acts of these tests, in milliseconds: short, so that a test that waits it out is quick. */
const SHORT = 600;
const SHORT_TABLE: ActTable = {
  ...ACT_WAITS,
  runPoll: { executor: "blocking", wait: SHORT },
  end: { executor: "yielding", wait: SHORT },
  status: { executor: "blocking", wait: SHORT },
  history: { executor: "blocking", wait: SHORT },
};
/** What a test allows past an exact figure: a machine that is busy takes longer than it says. */
const MARGIN = 1.2;

const TASK = "bun test";
const ended: Remembered = {
  task: TASK,
  session: 1,
  class: "tests",
  lane: "small",
  outcome: "passed",
  waited: spanOf(1, 1),
  ran: spanOf(1, 1),
  peak: 1,
  estimate: 1,
  strain: null,
};
const result = { end: "exited", exitCode: 0, peak: 1, strain: NO_STRAIN } as const;
const ending: Ending = {
  id: undefined,
  task: TASK,
  result,
  content: undefined,
  readContent: async () => undefined,
  history: ended,
};

let folder: string;
let file: string;
let store: QueueStore;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-"));
  file = join(folder, "queue.db");
  store = new QueueStore(file, simulatedProcess());
  // The queue exists before another process holds it.
  testActs().run("runPoll", (act) => blocking(act, (attempt) => store.upgrade(attempt)));
});
afterEach(() => {
  store.close();
  rmSync(folder, { recursive: true });
});

const acts = testActs({ table: SHORT_TABLE });
const runRows = () => {
  const db = new Database(file, { readonly: true });
  const { n } = db.query<{ n: number }, []>("select count(*) as n from run").get() ?? { n: 0 };
  db.close();
  return n;
};

describe("the end of a run, held by another process for longer than its budget", () => {
  test("is one budget: both writes together take the budget and one try, not one budget each", async () => {
    const holder = await holdLock(file);
    const said: string[] = [];
    const asked = performance.now();
    await endRun({ store, acts, say: (text) => said.push(text) }, ending);
    const took = performance.now() - asked;
    await holder.release();
    expect(took).toBeGreaterThanOrEqual(SHORT * 0.9);
    expect(took).toBeLessThanOrEqual(SHORT * MARGIN);
    expect(
      said.filter((text) => text.includes("has not recorded this job in its history")),
    ).toHaveLength(1);
    expect(runRows()).toBe(0);
  });

  test("writes the run once when the history, written after it, is the one that fails", async () => {
    const said: string[] = [];
    spyOn(store, "remember").mockImplementation(() => {
      throw new Error("disk full");
    });
    await endRun({ store, acts, say: (text) => said.push(text) }, ending);
    expect(said).toHaveLength(1);
    expect(runRows()).toBe(1);
  });
});

describe("the acts of one connection", () => {
  test("keep their own budget: an act that gave up spends nothing of the next one", () => {
    const waits: number[] = [];
    for (let round = 0; round < 2; round++) {
      acts.run("status", (act) =>
        blocking(act, (attempt) => store.writeAct(attempt, () => waits.push(attempt.wait))),
      );
    }
    expect(waits).toEqual([SHORT, SHORT]);
  });

  test("an act that waited for the lock has less to wait for in its next transaction, and tries once at 0", async () => {
    const holder = await holdLock(file);
    try {
      await acts.run("end", async (act) => {
        await expect(
          whileBusy(act, (attempt) => store.writeAct(attempt, () => 1)),
        ).rejects.toBeInstanceOf(Busy);
        expect(act.remaining()).toBe(0);
        expect(act.nextTry().wait).toBe(0);
      });
    } finally {
      await holder.release();
    }
  });

  test("a flow that works for long outside the queue still decides: only the lock is counted", () => {
    const machine = testClock();
    const sluggish = testActs({ table: SHORT_TABLE, clock: machine });
    const decided = sluggish.run("runPoll", (act) => {
      // What a sweep does between two transactions, which is no wait for the queue.
      machine.run(10 * SHORT);
      return blocking(act, (attempt) => store.writeAct(attempt, () => attempt.wait));
    });
    expect(decided).toBe(SHORT);
  });
});

describe("what a busy queue is told as", () => {
  test("a writer says it is busy now, and a reader says to try again", async () => {
    const holder = await holdLock(file);
    const reader = openReading(join(folder, "queue.db"), simulatedProcess(), BUSY_LATER);
    try {
      const writing = () =>
        acts.run("runPoll", (act) => blocking(act, (attempt) => store.writeAct(attempt, () => 1)));
      const reading = () =>
        acts.run("history", (act) => blocking(act, (attempt) => reader.readAct(attempt, () => 1)));
      expect(writing).toThrow(BUSY_NOW);
      expect(reading).toThrow(BUSY_LATER);
      expect(writing).toThrow(NoAnswer);
    } finally {
      reader.close();
      await holder.release();
    }
  });

  test("a queue that was deleted is told as a lost queue, and the next act opens what lies there", () => {
    const write = () =>
      testActs().run("runPoll", (act) =>
        blocking(act, (attempt) => store.writeAct(attempt, () => clock.now().wall)),
      );
    write();
    rmSync(file);
    expect(write).toThrow(NoAnswer);
    expect(write).not.toThrow();
  });
});
