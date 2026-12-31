import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import { StrayBusy } from "../../src/adapters/connections.ts";
import { Busy, NoAnswer } from "../../src/adapters/no-answer.ts";
import { openQueue, openReading } from "../../src/adapters/queue/queue-store.ts";
import { type EndedRun, endRun } from "../../src/app/end-run.ts";
import { blocking, whileBusy } from "../../src/app/while-busy.ts";
import { ACT_WAITS, type Act, type ActTable, LockBusy, TRY_WAIT } from "../../src/domain/acts.ts";
import { PassedThrough } from "../../src/domain/exits.ts";
import type { Remembered, StoredQueue } from "../../src/domain/stored-queue.ts";
import { holdLock } from "../adapters/holder.ts";
import {
  NO_STRAIN,
  simulatedProcess,
  spanOf,
  sqliteError,
  taskNamed,
  testActs,
  testClock,
} from "../support.ts";

/** The budget of the acts of these tests, in milliseconds: short, so that a test that waits it out is quick. */
const SHORT = 600;
const SHORT_TABLE: ActTable = {
  ...ACT_WAITS,
  runPoll: { ...ACT_WAITS.runPoll, wait: SHORT },
  end: { ...ACT_WAITS.end, wait: SHORT },
  status: { ...ACT_WAITS.status, wait: SHORT },
  history: { ...ACT_WAITS.history, wait: SHORT },
};

const TASK = taskNamed("bun test");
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
  peakedAwake: null,
  pressureAtStart: null,
  processor: null,
};
const result = {
  end: "exited",
  status: PassedThrough.exited(0),
  peak: 1,
  peakedAt: undefined,
  processor: undefined,
  complete: true,
  strain: NO_STRAIN,
  left: undefined,
} as const;
const ending: EndedRun = {
  run: undefined,
  task: TASK,
  result,
  content: undefined,
  readContent: async () => undefined,
  history: ended,
};

let folder: string;
let file: string;
let store: StoredQueue;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-"));
  file = join(folder, "queue.db");
  store = openQueue(file, simulatedProcess());
  // The queue exists before another process holds it.
  testActs().run("runPoll", (act) =>
    blocking(act, (attempt) => store.writeAct(attempt, () => undefined)),
  );
});
afterEach(() => {
  store.close();
  rmSync(folder, { recursive: true });
});

const acts = testActs({ table: SHORT_TABLE });
const refuse = (): never => {
  throw new LockBusy("busy");
};
const rowsOf = (table: "run" | "history") => {
  const db = new Database(file, { readonly: true });
  const { n } = db.query<{ n: number }, []>(`select count(*) as n from ${table}`).get() ?? { n: 0 };
  db.close();
  return n;
};
const runRows = () => rowsOf("run");
const historyRows = () => rowsOf("history");

describe("the end of a run, held by another process for longer than its budget", () => {
  // The rule is in lock time, which is what the act charged: the clock of the machine adds what its work takes, so
  // that no wall time is asserted.
  test("is one budget: both writes are one act, which spent its budget on the first and tried the second once", async () => {
    const holder = await holdLock(file);
    const said: string[] = [];
    const made: Act[] = [];
    const real = acts.run.bind(acts);
    spyOn(acts, "run").mockImplementation((name, flow) =>
      real(name, (act) => {
        made.push(act);
        return flow(act);
      }),
    );
    await endRun({ store, acts, say: (text) => said.push(text) }, ending);
    await holder.release();
    expect(made).toHaveLength(1);
    const [act] = made;
    expect(act?.waited()).toBeGreaterThanOrEqual(SHORT);
    expect(act?.remaining()).toBe(0);
    expect(act?.outcome()).toBe("gave-up");
    expect(
      said.filter((text) => text.includes("has not recorded this job in its history")),
    ).toHaveLength(1);
    expect(runRows()).toBe(0);
  });

  test("writes the run once when the history, written after it, finds the queue busy: the history is written when its try passes", async () => {
    const said: string[] = [];
    const patient = testActs({
      table: { ...SHORT_TABLE, end: { ...ACT_WAITS.end, wait: 3 * TRY_WAIT } },
    });
    const real = store.writeAct.bind(store);
    const runs = spyOn(store.runs, "saveRun");
    let calls = 0;
    spyOn(store, "writeAct").mockImplementation((attempt, work) => {
      // The first write is the run, the second is the first try of the history: its lock is busy, and charged.
      if (++calls === 2) attempt.acquire(() => refuse());
      return real(attempt, work);
    });
    await endRun({ store, acts: patient, say: (text) => said.push(text) }, ending);
    expect(said).toEqual([]);
    expect(runs).toHaveBeenCalledTimes(1);
    expect(runRows()).toBe(1);
    expect(historyRows()).toBe(1);
  });
});

describe("a busy met where no lock is taken", () => {
  test("ends the yielding act at once, with its own failure: there is nothing to wait for", async () => {
    let tries = 0;
    const failing = acts.run("end", (act) =>
      whileBusy(act, (attempt) => {
        tries++;
        store.writeAct(attempt, () => {
          // A second try is another failure, so that a retry is seen at once and not after a budget.
          throw tries === 1 ? sqliteError("SQLITE_BUSY") : new Error("tried again");
        });
      }),
    );
    await expect(failing).rejects.toBeInstanceOf(StrayBusy);
    expect(tries).toBe(1);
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
  test("a writer says it is busy now", async () => {
    const holder = await holdLock(file);
    try {
      const writing = () =>
        acts.run("runPoll", (act) => blocking(act, (attempt) => store.writeAct(attempt, () => 1)));
      expect(writing).toThrow(new Busy("the queue is busy"));
      expect(writing).toThrow(NoAnswer);
    } finally {
      await holder.release();
    }
  });

  // On a file of its own, with no writer open in this process: a second registry that meets a busy lock beside a
  // writer is the setup that breaks the first connection on the system SQLite of macOS.
  test("a reader says to try again", async () => {
    const other = join(folder, "other.db");
    const made = openQueue(other, simulatedProcess());
    testActs().run("runPoll", (act) =>
      blocking(act, (attempt) => made.writeAct(attempt, () => undefined)),
    );
    made.close();
    const holder = await holdLock(other);
    const reader = openReading(other, simulatedProcess(), "try again");
    try {
      const reading = () =>
        acts.run("history", (act) => blocking(act, (attempt) => reader.readAct(attempt, () => 1)));
      expect(reading).toThrow(new Busy("the queue is busy, try again in a moment"));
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
