import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as machine from "../../src/adapters/machine.ts";
import { Busy } from "../../src/adapters/no-answer.ts";
import * as processes from "../../src/adapters/processes.ts";
import { openQueue } from "../../src/adapters/queue/queue-store.ts";
import { remembered, settleRun } from "../../src/app/end-run.ts";
import { exitOf, PLACE_HELD, STILL_THERE } from "../../src/app/run-ending.ts";
import { runJob } from "../../src/app/run-job.ts";
import { follow } from "../../src/app/start-command.ts";
import type { Supervised } from "../../src/app/supervise.ts";
import { whileBusy } from "../../src/app/while-busy.ts";
import { ACT_WAITS } from "../../src/domain/acts.ts";
import type { Contained } from "../../src/domain/container.ts";
import type { End } from "../../src/domain/end.ts";
import { estimate, NO_PAST, REMEMBERED_RUNS } from "../../src/domain/estimate.ts";
import { Exit, PassedThrough, type RunEnding } from "../../src/domain/exits.ts";
import { memoryWatch } from "../../src/domain/memory-watch.ts";
import { NO_RECORD } from "../../src/domain/stop-record.ts";
import type { StoredQueue } from "../../src/domain/stored-queue.ts";
import { MINUTE } from "../../src/domain/units.ts";
import {
  endRuns,
  FAKE_DIGEST,
  inAct,
  NO_PLACE_BESIDE,
  NO_STRAIN,
  newJob,
  ORIGIN,
  readingAt,
  SENSED,
  shownAs,
  simulatedProcess,
  spanOf,
  storedJobs,
  taskNamed,
  testActs,
} from "../support.ts";

afterEach(endRuns);

/** What every result holds beside its end. */
const GIVEN = {
  peakedAt: undefined,
  processor: undefined,
  complete: true,
  strain: NO_STRAIN,
  left: undefined,
};

/** Each clock has its own values: a row that takes one clock's number for another's cannot pass. */
const job = {
  task: taskNamed("t"),
  session: 5,
  class: "tests",
  queuedAt: ORIGIN.wall + 1000,
  queuedAwake: ORIGIN.awake + 100,
} satisfies Parameters<typeof remembered>[0];
const turn = {
  lane: "large",
  cost: 2,
  started: { wall: ORIGIN.wall + 4000, awake: ORIGIN.awake + 400, local: ORIGIN.local },
  pressure: "warning",
} satisfies Parameters<typeof remembered>[1];
const endedAfter = (wall: number, awake: number | null) => ({
  wall: ORIGIN.wall + wall,
  awake: awake === null ? null : ORIGIN.awake + awake,
  local: ORIGIN.local,
});

test("the row of a job that ended: its lane, its waits and its estimate come from its turn, each as both clocks tell it", () => {
  const result = {
    end: "exited",
    status: PassedThrough.exited(0),
    peak: 1.5,
    ...GIVEN,
    processor: 1700,
  } as const;
  expect(remembered(job, turn, result, endedAfter(9000, 900))).toEqual({
    task: job.task,
    session: 5,
    class: "tests",
    lane: "large",
    outcome: "passed",
    waited: spanOf(3000, 300),
    ran: spanOf(5000, 500),
    peak: 1.5,
    peakedAwake: null,
    estimate: 2,
    processor: 1700,
    strain: NO_STRAIN,
    pressureAtStart: "warning",
  });
});

test("a run whose processor time nobody told has none in what is remembered, never 0", () => {
  const result = {
    end: "exited",
    status: PassedThrough.exited(0),
    peak: 1.5,
    ...GIVEN,
  } as const;
  expect(remembered(job, turn, result, endedAfter(9000, 900)).processor).toBeNull();
});

test("a row written where the awake clock is not read has no awake time, never the calendar under its name", () => {
  const result = {
    end: "exited",
    status: PassedThrough.exited(0),
    peak: 1.5,
    ...GIVEN,
  } as const;
  const blind = { ...turn, started: { ...turn.started, awake: null } };
  expect(
    remembered({ ...job, queuedAwake: null }, blind, result, endedAfter(9000, null)),
  ).toMatchObject({
    waited: spanOf(3000, null),
    ran: spanOf(5000, null),
  });
});

test("a clock set back gives a wait and a run time of 0 on the calendar, and none on the awake clock, never below", () => {
  const result = { end: "stopped", peak: 0, ...GIVEN } as const;
  expect(
    remembered(
      { ...job, queuedAt: ORIGIN.wall + 9000, queuedAwake: ORIGIN.awake + 9000 },
      turn,
      result,
      endedAfter(500, 300),
    ),
  ).toMatchObject({
    outcome: "stopped",
    waited: spanOf(0, null),
    ran: spanOf(0, null),
    peak: null,
  });
});

test("a job that ended before its first measure has no peak, not a peak of 0", () => {
  const result = {
    end: "exited",
    status: PassedThrough.exited(0),
    peak: 0,
    ...GIVEN,
  } as const;
  expect(remembered(job, turn, result, readingAt(9000)).peak).toBeNull();
});

test("the instant of the peak is counted on the awake clock from the start of the command, as its run time is", () => {
  const result = {
    end: "exited",
    status: PassedThrough.exited(0),
    ...GIVEN,
    peak: 1.5,
    peakedAt: { ...endedAfter(8000, 600), local: ORIGIN.local },
  } as const;
  const row = (awake: number | null) =>
    remembered(job, { ...turn, started: { ...turn.started, awake } }, result, endedAfter(9000, 900))
      .peakedAwake;
  expect([row(turn.started.awake), row(null)]).toEqual([200, null]);
});

/** One result of every kind of end: a kind that is not listed here does not compile. */
const EVERY_RESULT: Record<End["end"], Supervised> = {
  exited: { end: "exited", status: PassedThrough.exited(3), peak: 1.5, ...GIVEN },
  "too long": { end: "too long", peak: 1.5, ...GIVEN },
  stopped: { end: "stopped", peak: 1.5, ...GIVEN },
  unwatched: { end: "unwatched", peak: 1.5, ...GIVEN },
  runaway: { end: "runaway", threshold: 14, span: 60_000, peak: 20, ...GIVEN },
};

const said = (result: Supervised, placed = true) => {
  const lines: string[] = [];
  const queue = {
    say: (text: string) => lines.push(text),
    units: { minutes: (n: number) => `${n}min`, size: (gb: number) => `${gb}GB` },
  };
  const code = Exit.run.exit(exitOf(result, queue, 30, shownAs(["bun", "test"]), placed)).status;
  return { code, lines };
};

test.each([
  ["exited", 3, 0],
  ["too long", 124, 1],
  ["stopped", 143, 0],
  ["unwatched", 1, 1],
  ["runaway", 137, 1],
] as const)("the caller of a command that ended as %s gets %i and %i line", (end, code, lines) => {
  const told = said(EVERY_RESULT[end]);
  expect(told.code).toBe(code);
  expect(told.lines).toHaveLength(lines);
});

test.each([
  ["with a place says that it is held for it", true, PLACE_HELD],
  ["beside the queue says only what is left", false, STILL_THERE],
])("a stop that left something ends the run as usual, and one %s", (_, placed, line) => {
  const left = { asked: ORIGIN, killDue: ORIGIN, found: [] };
  const usual = said(EVERY_RESULT["too long"], placed);
  const told = said({ ...EVERY_RESULT["too long"], left }, placed);
  expect(told).toEqual({ code: usual.code, lines: [line, ...usual.lines] });
});

test("a runaway says the facts, not an advice that was followed", () => {
  expect(said(EVERY_RESULT.runaway).lines).toEqual([
    "stopped after 1min above 14GB with the memory under pressure (peak 20GB): it leaks or loops, run it again once that is fixed: bun test",
  ]);
});

describe("what a finished run leaves in the queue", () => {
  const TASK = taskNamed("bun test");
  const learned = async (...results: Supervised[]) => {
    const store = openQueue(":memory:", simulatedProcess());
    for (const result of results) {
      await testActs().run("end", (act) =>
        whileBusy(act, (attempt) =>
          settleRun(store, attempt, { run: undefined, task: TASK, result, pass: undefined }),
        ),
      );
    }
    const runs = inAct(store, () => store.runs.past(TASK.text).own);
    store.close();
    return runs;
  };

  test("the place given back is the row of its run, and no other's", async () => {
    const store = openQueue(":memory:", simulatedProcess());
    const mine = newJob();
    const [other] = inAct(store, () => [
      store.jobs.add({ ...mine, born: "another run" }),
      store.jobs.add(mine),
    ]);
    const settled = { run: mine, task: TASK, result: EVERY_RESULT.exited, pass: undefined };
    await testActs().run("end", (act) =>
      whileBusy(act, (attempt) => settleRun(store, attempt, settled)),
    );
    expect(inAct(store, () => storedJobs(store).map((row) => row.id))).toEqual([other]);
    store.close();
  });

  // A queue file put back while its run already runs holds the row it waited with: that run's end takes it.
  test("a row of the run that was never started leaves at its end as any other, or keeps what its stop left", async () => {
    const after = async (left: Supervised["left"]) => {
      const store = openQueue(":memory:", simulatedProcess());
      const mine = newJob();
      inAct(store, () => store.jobs.add(mine));
      const result = { ...EVERY_RESULT.exited, left };
      const settled = { run: mine, task: TASK, result, pass: undefined };
      await testActs().run("end", (act) =>
        whileBusy(act, (attempt) => settleRun(store, attempt, settled)),
      );
      const rows = inAct(store, () => [storedJobs(store).length, store.jobs.stops().size]);
      store.close();
      return rows;
    };
    expect(await after(undefined)).toEqual([0, 0]);
    expect(await after({ asked: ORIGIN, killDue: ORIGIN, found: [] })).toEqual([1, 1]);
  });

  const passed = { ...EVERY_RESULT.exited, status: PassedThrough.exited(0) };
  // The store keeps a run past the last ones by its column, the estimate trusts it by `showsNeed`: one fact.
  test.each<[string, Supervised, boolean]>([
    ["that passed", passed, true],
    ["that passed, not told in full", { ...passed, complete: false }, false],
    ["that failed", EVERY_RESULT.exited, false],
    ["stopped at its limit", EVERY_RESULT["too long"], false],
    ["stopped on request", EVERY_RESULT.stopped, false],
    ["that nobody watched", EVERY_RESULT.unwatched, false],
    ["that ran away", EVERY_RESULT.runaway, false],
    ["with no measure", { ...passed, peak: 0 }, false],
  ])(
    "a run %s is kept past the last ones only when it showed the need",
    async (_, result, kept) => {
      const marked = { ...result, peak: result.peak && 5 };
      const later = Array.from({ length: REMEMBERED_RUNS }, () => EVERY_RESULT.exited);
      expect((await learned(marked)).some((run) => run.showsNeed)).toBe(kept);
      expect((await learned(marked, ...later)).some((run) => run.peak === 5)).toBe(kept);
    },
  );

  test("a run that ended by itself or at its limit teaches its peak", async () => {
    expect(await learned(EVERY_RESULT.exited)).toEqual([{ peak: 1.5, showsNeed: false }]);
    expect(await learned(EVERY_RESULT["too long"])).toEqual([{ peak: 1.5, showsNeed: false }]);
  });

  test("passes of which the memory was not told in full raise the price of a rule and never lower it", async () => {
    const RULE = 4;
    const priced = async (peak: number, complete: boolean) => {
      const passed = { ...EVERY_RESULT.exited, status: PassedThrough.exited(0), peak, complete };
      const own = await learned(passed, passed, passed);
      const basis = { fallback: RULE, given: null, unknown: false, ofWrapper: false };
      return estimate({ ...NO_PAST, own }, basis).cost;
    };
    expect(await priced(0.1, true)).toBe(0.1);
    expect(await priced(0.1, false)).toBe(RULE);
    expect(await priced(RULE + 1, false)).toBe(RULE + 1);
  });

  test("a stop, a lost guard and a runaway teach nothing: their peak is not what the command needs", async () => {
    expect(await learned(EVERY_RESULT.stopped)).toEqual([]);
    expect(await learned(EVERY_RESULT.unwatched)).toEqual([]);
    expect(await learned(EVERY_RESULT.runaway)).toEqual([]);
  });
});

describe("a whole run", () => {
  /** The limit, in minutes, at which the command is stopped: a tenth of a second. */
  const SOON = 0.002;
  const LEFT = { asked: ORIGIN, killDue: ORIGIN, found: [] };

  /**
   * One whole run on `store`: what it said, how it ended, and whether its command was started. The command has no
   * container, and its real stop is made to give something back, as one with a process that no KILL ends does.
   */
  async function run(
    store: StoredQueue,
    stopped: Promise<NodeJS.Signals> = new Promise(() => {}),
  ): Promise<{ said: string[]; ending: RunEnding; started: boolean }> {
    const { launch } = processes;
    let started = false;
    const faked = [
      spyOn(processes, "enterContainers").mockImplementation(() => {}),
      spyOn(processes, "keepAwake").mockImplementation(() => {}),
      spyOn(processes, "hasTerminal").mockImplementation(() => true),
      spyOn(processes, "launch").mockImplementation((...args) => {
        started = true;
        const { running, pid } = launch(...args);
        const stop: typeof running.stop = async (...asked) => {
          await running.stop(...asked);
          return LEFT;
        };
        return { running: { ...running, stop }, pid };
      }),
      spyOn(machine, "readSensed").mockImplementation(() => SENSED),
    ];
    const said: string[] = [];
    try {
      const ending = await runJob(
        {
          command: ["/bin/sleep", "60"],
          folder: tmpdir(),
          env: {},
          session: 1,
          priority: false,
          allowRefused: false,
          fresh: true,
          cost: 1,
          timeout: SOON,
        },
        {
          rules: [],
          digest: FAKE_DIGEST,
          store,
          acts: testActs(),
          stopped,
          say: (text) => said.push(text),
          placeBeside: NO_PLACE_BESIDE,
          describe: () => "",
          describeOverruled: () => "",
          units: { minutes: String, size: String },
        },
      );
      return { said, ending, started };
    } finally {
      for (const fake of faked) fake.mockRestore();
    }
  }

  test("asked to stop before its command is started does not start it", async () => {
    const store = openQueue(":memory:", simulatedProcess());
    const asked = Promise.resolve<NodeJS.Signals>("SIGTERM");
    expect(await run(store, asked)).toEqual({ said: [], ending: "stopped", started: false });
    store.close();
  });

  test("whose stop leaves something keeps its row with the stop written, and says its place is held", async () => {
    const store = openQueue(":memory:", simulatedProcess());
    expect((await run(store)).said).toContain(PLACE_HELD);
    expect(inAct(store, () => [storedJobs(store).length, store.jobs.stops().size])).toEqual([1, 1]);
    store.close();
  });

  test("whose stop leaves something, beside the queue, says only what is left", async () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-run-"));
    // A queue under a plain file cannot be used.
    writeFileSync(join(folder, "file"), "");
    const store = openQueue(join(folder, "file", "queue.db"), simulatedProcess());
    try {
      const { said } = await run(store);
      expect(said).toContain(STILL_THERE);
      expect(said).not.toContain(PLACE_HELD);
    } finally {
      store.close();
      rmSync(folder, { recursive: true });
    }
  });
});

describe("the write of what holds the place of a started command", () => {
  const MINUTES = 3;
  const DONE = PassedThrough.exited(0);

  /** Follows a command that ends by itself, with a queue whose write fails so: what was asked of it and said, in order. */
  async function followed(failure: Error) {
    const calls: string[] = [];
    const started: Contained = {
      container: { kind: "session", id: 1, born: "1" },
      command: { pid: 2, born: "2" },
      exited: Promise.resolve(DONE),
      processorTime: () => undefined,
      measure: () => ({ gb: 0, complete: true }),
      forward() {},
      stop: async () => undefined,
      detach() {},
      release: () => calls.push("release"),
      abort: () => calls.push("abort"),
    };
    const faked = [
      spyOn(processes, "hasTerminal").mockImplementation(() => false),
      spyOn(processes, "startInContainer").mockImplementation(async () => started),
    ];
    const store = openQueue(":memory:", simulatedProcess());
    const writeAct = () => {
      throw failure;
    };
    const table = { ...ACT_WAITS, start: { ...ACT_WAITS.start, wait: MINUTES * MINUTE } };
    try {
      const result = await follow(
        { argv: ["true"], env: {}, folder: tmpdir(), contained: true },
        { id: 1, startedAt: ORIGIN.wall, job: newJob() },
        {
          store: { ...store, writeAct },
          acts: testActs({ table }),
          say: (text) => calls.push(text),
          units: { minutes: (n) => `${n} minutes` },
        },
        {
          limit: 1,
          stopped: new Promise(() => {}),
          watch: memoryWatch({ ceiling: () => 1, pressure: () => "normal" }),
          record: NO_RECORD,
        },
      );
      return { calls, end: result?.end };
    } finally {
      for (const fake of faked) fake.mockRestore();
      store.close();
    }
  }

  test("a queue that stays busy: the command is not started, and the wait said is that of the act", async () => {
    expect(await followed(new Busy("the queue is busy"))).toEqual({
      calls: ["abort", `the queue stayed busy for ${MINUTES} minutes: the command was not started`],
      end: undefined,
    });
  });

  test("a queue that cannot be used: the command goes on beside it, and that is said", async () => {
    expect(await followed(new Error("disk full"))).toEqual({
      calls: ["the queue has not recorded this job: disk full", "release"],
      end: "exited",
    });
  });
});
