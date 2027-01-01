import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { openQueue } from "../../src/adapters/queue/queue-store.ts";
import { historyDoc } from "../../src/cli/history.ts";
import { summarize } from "../../src/domain/history.ts";
import { parseJson } from "../../src/domain/json.ts";
import { HOUR, SECOND } from "../../src/domain/units.ts";
import {
  at,
  BURNS_TWICE,
  expectBurntTwice,
  inAct,
  jsonAt,
  jsonObjects,
  simulatedProcess,
  storedJobs,
} from "../support.ts";
import { atTerminal } from "../terminal.ts";
import { until } from "../until.ts";
import { sh, TestMachine, UNTIL_ENDED } from "./machine.ts";

const RULE = { why: "reason", cost: 1, timeout: 5, cached: false };
const RULES = [
  { ...RULE, class: "check", match: "check\\.js", cached: true },
  { ...RULE, class: "plain", match: "^/bin/sh" },
];

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine(RULES);
});
afterEach(() => machine.stop());

/** Milliseconds a job is kept waiting, once it is seen to wait: what its history has to show. */
const HELD_BEHIND = 2 * SECOND;
/** Milliseconds the job that holds memory runs, at least: what its history has to show. */
const RAN_AT_LEAST = SECOND;
/** Holds 60 MB until its test says, and says that it does. */
const HOLDS = `${process.execPath} -e 'const fs = require("node:fs"); globalThis.h = Buffer.alloc(60 * 1024 ** 2, 1); fs.appendFileSync(process.env.LOG, "held\\n"); await Bun.sleep(${RAN_AT_LEAST}); while (!fs.existsSync(process.env.LOG + ".end")) await Bun.sleep(50);'`;

/** `menisk run` of a job that holds memory, to its end, which comes once what it holds has been measured. */
async function runMeasured(...args: string[]) {
  const { wrapper, measured } = machine.underWatch(...args);
  await until(() => machine.logged().length === 1);
  await measured();
  machine.endJob();
  return machine.result(wrapper);
}
const day = async (...args: string[]) => {
  const told = parseJson(
    (await machine.result(machine.menisk("history", "--json", ...args))).output,
  );
  return { total: jsonAt(told, "total"), classes: jsonObjects(jsonAt(told, "classes")) };
};
const queueDb = () => join(machine.home, ".menisk", "queue.db");
/** The rows of a query as the database gives them: what each holds is for the test to narrow. */
const table = (query: string) => machine.rows<Record<string, unknown>>(query);
/** Changes the queue as no program of Menisk does. */
const change = (statement: string) => {
  const db = new Database(queueDb());
  try {
    db.run(statement);
  } finally {
    db.close();
  }
};
/** Cancels the whole transaction that writes it, as a full disk does. */
const refuseHistory = () =>
  change(
    "create trigger refuse before insert on history begin select raise(rollback, 'database or disk is full'); end",
  );

describe("what a finished job leaves", () => {
  test("the processor time of its command, from the guard of its container to the history", async () => {
    await machine.result(machine.menisk("run", ...sh(BURNS_TWICE)));
    const row = at(table("select used from history_processor"), 0);
    expectBurntTwice(jsonAt(row, "used"));
  });

  test("the whole row of a job: class, lane, wait, run time, peak, estimate, end", async () => {
    const before = Date.now();
    await runMeasured("--cost", "0.2", ...sh(HOLDS));
    const after = Date.now();
    const row = at(table("select * from history"), 0);
    expect(row).toMatchObject({ class: "plain", lane: "small", outcome: "passed", estimate: 0.2 });
    expect(jsonAt(row, "ran")).toBeGreaterThanOrEqual(RAN_AT_LEAST);
    expect(jsonAt(row, "peak")).toBeGreaterThan(0.05);
    // Its wait and its run are two parts of the one call, and it ended within it.
    const { waited, ran, at: ended } = row;
    if (typeof waited !== "number" || typeof ran !== "number" || typeof ended !== "number")
      throw new Error("the history holds no times for the job");
    expect(waited + ran).toBeLessThanOrEqual(after - before);
    expect(ended).toBeGreaterThanOrEqual(before);
    expect(ended).toBeLessThanOrEqual(after);
    expect(Object.keys(row)).not.toContain("queued_at");
  });

  test("a --cost that its last run showed too low is told, and the measure is booked", async () => {
    await runMeasured("--cost", "0.01", ...sh(HOLDS));
    const second = await machine.run("--cost", "0.01", ...sh(HOLDS));
    const rows = table("select estimate, peak from history order by id");
    const first = jsonAt(at(rows, 0), "peak");
    expect(at(rows, 1)).toMatchObject({ estimate: first });
    expect(second.errors).toContain("menisk: the last runs of this command here used up to ");
    expect(second.errors).toContain(", so that is booked, not the 0.0GB of --cost");
  });

  test("how it ended, whatever its exit code or its end", async () => {
    // 0.1 GB is a small job on any machine.
    await machine.run("--cost", "0.1", ...sh("exit 0"));
    await machine.run("--cost", "0.1", ...sh("exit 3"));
    await machine.run("--cost", "0.1", "--timeout", "0.01", ...sh("sleep 60"));
    expect(table("select outcome, lane, estimate from history order by id")).toMatchObject([
      { outcome: "passed", lane: "small", estimate: 0.1 },
      { outcome: "failed", lane: "small" },
      { outcome: "time limit", lane: "small" },
    ]);
    // A job that ended before its first measure has shown no peak: never a peak of 0.
    expect(table("select count(*) as n from history where peak = 0")).toEqual([{ n: 0 }]);
  });

  test("how long it waited behind another, which is not how long it ran", async () => {
    const holder = machine.menisk("run", "--cost", "1000", ...sh(UNTIL_ENDED));
    await until(async () => (await machine.status()).lanes[1]?.running.length === 1);
    const before = Date.now();
    const behind = machine.run("--cost", "1000", ...sh("sleep 0.5"));
    await until(async () => (await machine.status()).lanes[1]?.waiting.length === 1);
    await Bun.sleep(HELD_BEHIND);
    const released = Date.now();
    machine.endJob();
    await behind;
    const after = Date.now();
    await holder.exited;
    const waiter = at(table("select waited, ran from history order by id desc limit 1"), 0);
    const { waited, ran } = waiter;
    if (typeof waited !== "number" || typeof ran !== "number")
      throw new Error("the history holds no times for the job");
    expect(waited).toBeGreaterThan(800);
    expect(ran).toBeGreaterThanOrEqual(500);
    // It ran only once the job ahead was let go, so no part of its wait is in its run.
    expect(ran).toBeLessThanOrEqual(after - released);
    expect(waited + ran).toBeLessThanOrEqual(after - before);
  });

  test("a stop on request is remembered as a stop", async () => {
    const stopped = machine.menisk("run", ...sh("echo start >> $LOG; sleep 60"));
    await until(() => machine.logged().length === 1);
    stopped.kill("SIGTERM");
    await stopped.exited;
    expect(table("select outcome from history")).toEqual([{ outcome: "stopped" }]);
  });

  test("a pass that answered is counted, with the time the check usually takes", async () => {
    const check = ["--", "bun", "check.js", "pass"];
    await machine.run(...check);
    await machine.run(...check);
    const { total, classes } = await day();
    expect(total).toMatchObject({ runs: 1, kept: 1 });
    expect(jsonAt(total, "saved")).toBeGreaterThan(0);
    expect(classes).toMatchObject([{ class: "check", runs: 1, kept: 1 }]);
    // GB.h, unrounded: the run held its booking, the pass nothing.
    expect(jsonAt(total, "held")).toBeGreaterThan(0);
  });
});

describe("a history that cannot be written, as on a full disk", () => {
  beforeEach(async () => {
    await machine.run(...sh("exit 0"));
    refuseHistory();
  });

  test("a check answered by a pass still exits 0, and says so", async () => {
    const check = ["--", "bun", "check.js", "pass"];
    const first = await machine.run(...check);
    const again = await machine.run(...check);
    expect([first.code, again.code]).toEqual([0, 0]);
    expect(first.errors).toContain("not recorded this job in its history");
    expect(again.errors).toContain("already passed on this content");
    expect(again.errors).toContain("not recorded this job in its history");
    expect(machine.logged()).toHaveLength(1);
  });

  test("the end of a job still frees its place and teaches its estimate", async () => {
    const { code, errors } = await runMeasured(...sh(`${HOLDS}; exit 4`));
    expect(code).toBe(4);
    expect(errors).toContain("not recorded this job in its history");
    const { lanes } = await machine.status();
    expect(lanes.flatMap((lane) => [...lane.running, ...lane.waiting])).toEqual([]);
    expect(table("select passed from run where passed = 0")).toEqual([{ passed: 0 }]);
  });
});

/** Writes a run of `peak` GB (none when it was not measured), expected at 0.5 GB, as no program of Menisk does. */
const addRun = (peak: number | null, outcome = "passed") =>
  change(
    `insert into history (at, task, class, lane, outcome, waited, ran, peak, estimate)
     values (${Date.now()}, 't', 'plain', 'small', '${outcome}', 0, 1000, ${peak ?? "null"}, 0.5)`,
  );
const shownHistory = async () => (await machine.result(machine.menisk("history"))).output;
/** The cells of the row of a name, by the key of each column. */
function cellsOf(output: string, name: string) {
  const lines = output.split("\n").map((line) => line.split("\t"));
  const head = lines.find(([first]) => first === "class") ?? [];
  const row = lines.find(([first]) => first === name) ?? [];
  return Object.fromEntries(head.map((key, at) => [key, row[at]]));
}

describe("a figure of history is a share or a time of what it was taken from", () => {
  // The first run makes the queue file: the others are written beside it.
  beforeEach(async () => {
    await machine.run("--cost", "0.1", ...sh("exit 0"));
    change("delete from history");
  });

  test("the runs above their estimate are told among those that were measured", async () => {
    addRun(0.6);
    addRun(0.7);
    for (let run = 0; run < 8; run++) addRun(null);
    const output = await shownHistory();
    expect(output).toContain(
      "Memory: 2 of 2 measured runs seen above the estimate (100%), the largest at 0.7GB, 8 left out\n",
    );
    expect(cellsOf(output, "plain")).toMatchObject({ runs: "10", under: "100%" });
    expect((await day()).total).toMatchObject({ runs: 10, measured: 2, under: 2 });
  });

  test("none above among the measured runs is 0%, and no run measured is no figure", async () => {
    addRun(null);
    const unmeasured = await shownHistory();
    expect(unmeasured).toContain("Memory: no run counted, 1 left out\n");
    expect(cellsOf(unmeasured, "plain")).toMatchObject({ under: "-" });
    addRun(0.4);
    const measured = await shownHistory();
    expect(measured).toContain(
      "Memory: 0 of 1 measured run seen above the estimate (0%), the largest at 0.4GB, 1 left out\n",
    );
    expect(cellsOf(measured, "plain")).toMatchObject({ under: "0%" });
  });

  // A run that ran away was measured and is left out on purpose, its peak being that of the guard.
  test("the runs that ran away are told among those left out", async () => {
    addRun(9, "runaway");
    expect(await shownHistory()).toContain(
      "Memory: no run counted, 1 left out, 1 of them ran away\n",
    );
    addRun(0.4);
    addRun(null, "stopped");
    expect(await shownHistory()).toContain(
      "Memory: 0 of 1 measured run seen above the estimate (0%), the largest at 0.4GB, 2 left out, 1 of them ran away\n",
    );
    expect((await day()).total).toMatchObject({ runs: 3, measured: 1, ranAway: 1 });
  });

  test("what passes saved is called machine time, and no wait is told when nothing ran", async () => {
    change(
      `insert into history (at, task, class, lane, outcome, waited, ran, peak, estimate)
       values (${Date.now()}, 't', 'plain', 'small', 'kept', 0, 90000, null, 0.5)`,
    );
    const output = await shownHistory();
    expect(output).toContain("1 more passed without running (about 1m30s of machine time saved).");
    expect(output).not.toMatch(/^(Work|Wait):/m);
    expect(output).toMatch(/^Passes: answered in 0s for half/m);
    expect(cellsOf(output, "plain")).toMatchObject({ saved: "1m30s" });
    expect(jsonAt((await day()).total, "saved")).toBe(90_000);
  });
});

describe("the legend of history", () => {
  const lane = (outcome: "passed" | "kept") => ({
    class: "type-check",
    lane: "large" as const,
    outcome,
    waited: { wall: 0, awake: 0 },
    ran: { wall: 90_000, awake: 90_000 },
    peak: outcome === "kept" ? null : 3,
    estimate: 4,
  });
  const doc = historyDoc(summarize([lane("passed"), lane("kept")]), 1);
  /** The columns that no sentence is about: the names of the rows, and the plain count of runs. */
  const UNSAID = ["CLASS", "RUNS"];

  // A column that the window leaves out is not explained: the reader has nowhere to look for it.
  test.each([200, 80, 70])("names the columns drawn, and no other, at %i columns", (columns) => {
    const lines = atTerminal(doc, { columns, plain: true }).split("\n");
    const head = lines.find((line) => line.trimStart().startsWith("CLASS")) ?? "";
    const drawn = head.trim().split(/\s{2,}/);
    const prose = lines.join(" ").replace(/\s+/g, " ");
    const explained = [...prose.matchAll(/\b([A-Z]{3,}(?: [A-Z]+)*) (?:is|did)\b/g)];
    expect(explained.map((said) => said[1])).toEqual(
      drawn.filter((name) => !UNSAID.includes(name)),
    );
  });

  // Seven runs, four of them measured: a narrow window wraps the sentence of the memory next to its marks.
  test.each([
    [1, 60],
    [1, 72],
    [4, 60],
    [4, 72],
  ])("parts no mark from what it follows, with %i runs above, at %i columns", (over, columns) => {
    const runs = [
      ...Array(over).fill({ ...lane("passed"), peak: 5 }),
      ...Array(4 - over).fill(lane("passed")),
      ...Array(3).fill({ ...lane("passed"), peak: null }),
    ];
    const text = atTerminal(historyDoc(summarize(runs), 1), { columns, plain: true });
    expect(text.replace(/\s+/g, " ")).toContain(`${over} of 4 measured runs`);
    expect(text.split("\n").filter((line) => /^\s*[,.;:)]/.test(line))).toEqual([]);
  });

  test("shows what passes saved in a window of 80 columns", () => {
    expect(atTerminal(doc, { columns: 80, plain: true })).toMatch(/^ *CLASS .* SAVED$/m);
  });
});

describe("menisk history", () => {
  test("says there is nothing before anything ran", async () => {
    const { output, code } = await machine.result(machine.menisk("history"));
    expect({ output, code }).toEqual({ output: "No command in the last 24 hours.\n", code: 0 });
    expect(existsSync(queueDb())).toBe(false);
  });

  test("answers in text a person reads", async () => {
    await machine.run(...sh("exit 0"));
    const { output } = await machine.result(machine.menisk("history"));
    expect(output).toStartWith("Last 24 hours: 1 command ran.\n");
    expect(output).toMatch(/^Work: \d+s of run time, added up over the commands$/m);
    expect(output).toMatch(
      /^Wait: \d+s added up, half waited \d+s or less, 9 in 10 waited \d+s or less$/m,
    );
    // A run this short may end before its memory was read once: either sentence is then the true one.
    expect(output).toMatch(
      /^Memory: (no run counted, 1 left out$|0 of 1 measured run seen above)/m,
    );
    expect(output).toContain(
      "lane\theld\truns\tpasses\twait\tslow\tran\testimate\tpeak\tunder\tsaved",
    );
    expect(output).toMatch(/^plain\t(100%|-)\t1\t/m);
  });

  test("tells what the passes saved and how long they waited, in machine time", async () => {
    const check = ["--", "bun", "check.js", "pass"];
    await machine.run(...check);
    await machine.run(...check);
    const { output } = await machine.result(machine.menisk("history"));
    expect(output).toMatch(
      /1 more passed without running \(about \d+[sm][^)]* of machine time saved\)/,
    );
    expect(output).toMatch(/^Passes: answered in \d+s for half, \d+s for 9 in 10$/m);
  });

  test("--days reaches back as far as asked, and no farther", async () => {
    await machine.run(...sh("exit 0"));
    change(
      `insert into history (at, task, class, lane, outcome, waited, ran, peak, estimate)
       values (${Date.now() - 30 * HOUR}, 't', 'old', 'small', 'passed', 0, 1, 0.1, 0.1)`,
    );
    const classes = async (...args: string[]) =>
      (await day(...args)).classes.map((one) => one.class).sort();
    expect(await classes()).toEqual(["plain"]);
    expect(await classes("--days", "2")).toEqual(["old", "plain"]);
  });

  test("counts no row dated ahead of the clock", async () => {
    await machine.run(...sh("exit 0"));
    change(
      `insert into history (at, task, class, lane, outcome, waited, ran, peak, estimate)
       values (${Date.now() + HOUR}, 't', 'ahead', 'small', 'passed', 0, 1, 0.1, 0.1)`,
    );
    expect((await day()).classes.map((one) => one.class)).toEqual(["plain"]);
  });

  test("asks for no more than what is kept", async () => {
    const { errors, code } = await machine.result(machine.menisk("history", "--days", "8"));
    expect({ code, errors }).toEqual({
      code: 2,
      errors: "menisk: --days takes at most 7, what history reads (see menisk history --help)\n",
    });
  });

  test("on a busy database, says so in a line", async () => {
    const made = openQueue(queueDb(), simulatedProcess());
    inAct(made, () => storedJobs(made));
    made.close();
    const holder = new Database(queueDb());
    holder.run("begin exclusive");
    try {
      const { errors, code } = await machine.result(machine.menisk("history"));
      expect(errors).not.toContain("at ");
      expect({ code, errors }).toEqual({ code: 2, errors: "menisk: the queue is busy\n" });
    } finally {
      holder.run("rollback");
      holder.close();
    }
  });
});
