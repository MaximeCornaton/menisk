import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import type { Day } from "../../src/domain/history.ts";
import { TestMachine } from "./machine.ts";

setDefaultTimeout(60_000);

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

const run = (...args: string[]) => machine.result(machine.menisk("run", ...args));
const sh = (script: string) => ["--", "/bin/sh", "-c", script];
const day = async (): Promise<Day> =>
  JSON.parse((await machine.result(machine.menisk("history", "--json"))).output);
const queueDb = () => join(machine.home, ".menisk", "queue.db");

describe("what a finished job leaves", () => {
  test("how it ended, whatever its exit code or its end", async () => {
    await run(...sh("exit 0"));
    await run(...sh("exit 3"));
    await run("--timeout", "0.01", ...sh("sleep 60"));
    const { classes } = await day();
    expect(classes).toMatchObject([{ class: "plain", runs: 3 }]);
    const db = new Database(queueDb(), { readonly: true });
    const rows = db
      .query("select outcome, lane, waited, ran, estimate from history order by id")
      .all();
    expect(rows).toMatchObject([
      { outcome: "passed", lane: "small", estimate: 1 },
      { outcome: "failed", lane: "small" },
      { outcome: "time limit", lane: "small" },
    ]);
    db.close();
  });

  test("how long it waited behind another, and how long it ran", async () => {
    const holder = machine.menisk("run", "--cost", "1000", ...sh("sleep 1"));
    while (!machine.logged().length && !(await machine.status()).lanes[1]?.running.length) {
      await Bun.sleep(50);
    }
    await run("--cost", "1000", ...sh("sleep 0.3"));
    await holder.exited;
    const { lanes } = await day();
    const [, large] = lanes;
    expect(large?.runs).toBe(2);
    expect(large?.waited.ninetieth).toBeGreaterThan(500);
    expect(large?.ran.median).toBeLessThan(1500);
  });

  test("a stop on request is remembered as a stop", async () => {
    const stopped = machine.menisk("run", ...sh("echo start >> $LOG; sleep 60"));
    while (!machine.logged().length) await Bun.sleep(50);
    stopped.kill("SIGTERM");
    await stopped.exited;
    const db = new Database(queueDb(), { readonly: true });
    expect(db.query("select outcome from history").all()).toEqual([{ outcome: "stopped" }]);
    db.close();
  });

  test("a pass that answered is counted, with the time the check usually takes", async () => {
    const check = ["--", "bun", "check.js", "pass"];
    await run(...check);
    await run(...check);
    const { total, classes } = await day();
    expect(total).toMatchObject({ runs: 1, kept: 1 });
    expect(total.saved).toBeGreaterThan(0);
    expect(classes).toMatchObject([{ class: "check", runs: 1, kept: 1 }]);
  });
});

test("a history that cannot be written changes nothing for the command, its pass nor its estimate", async () => {
  await run(...sh("exit 0"));
  const db = new Database(queueDb());
  db.run(
    "create trigger refuse before insert on history begin select raise(abort, 'refused'); end",
  );
  db.close();
  const { code, errors } = await run("--", "bun", "check.js", "pass");
  expect({
    code,
    errors: errors.includes("not recorded this job in its history: refused"),
  }).toEqual({
    code: 0,
    errors: true,
  });
  const again = await run("--", "bun", "check.js", "pass");
  expect(again.errors).toContain("already passed on this content");
  expect(again.errors).toContain("not recorded this job in its history");
  const reader = new Database(queueDb(), { readonly: true });
  expect(reader.query("select count(*) as n from run").get()).toEqual({ n: 2 });
  reader.close();
});

describe("menisk history", () => {
  test("says there is nothing before anything ran", async () => {
    const { output, code } = await machine.result(machine.menisk("history"));
    expect({ output, code }).toEqual({ output: "No command in the last 24 hours.\n", code: 0 });
  });

  test("answers in text a person reads", async () => {
    await run(...sh("exit 0"));
    const { output } = await machine.result(machine.menisk("history"));
    expect(output).toContain("Last 24 hours: 1 commands ran, 0 not run because they had passed");
    expect(output).toContain("waited 0:00 in the median");
    expect(output).toMatch(/LANE\s+RUNS\s+WAIT 50%/);
    expect(output).toMatch(/plain\s+1/);
  });

  test("asks for no more than what is kept", async () => {
    const { errors, code } = await machine.result(machine.menisk("history", "--days", "8"));
    expect({ code, errors }).toEqual({
      code: 2,
      errors: "menisk: --days takes at most 7, what is kept\n",
    });
  });
});
