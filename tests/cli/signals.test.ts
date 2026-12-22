import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { constants } from "node:os";
import { until } from "../until.ts";
import { HAS_TERMINAL_TOOL, MAIN, TestMachine } from "./machine.ts";

// What a caller sees of a command is the same in a container as without one: by status, and by signal.
setDefaultTimeout(60_000);

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine([]);
});
afterEach(() => machine.stop());

const SIGNALS = [
  "SEGV",
  "ABRT",
  "PIPE",
  "BUS",
  "XFSZ",
  "QUIT",
  "HUP",
  "USR1",
  "INT",
  "TERM",
  "KILL",
];

/** What a shell reports of a command it ran: 128 and the number of the signal that ended it. */
async function direct(script: string): Promise<number> {
  const child = Bun.spawn(["/bin/sh", "-c", `/bin/sh -c '${script}'; echo $?`], {
    detached: true,
    stdout: "pipe",
    stderr: "ignore",
  });
  return Number((await new Response(child.stdout).text()).trim());
}

for (const name of SIGNALS) {
  test(`the command that ends by SIG${name} ends the same with and without a container`, async () => {
    const script = `kill -s ${name} $$`;
    const { code } = await machine.result(machine.menisk("run", "--", "/bin/sh", "-c", script));
    expect(code).toBe(await direct(script));
    expect(code).toBe(
      128 + (constants.signals[`SIG${name}` as keyof typeof constants.signals] ?? 0),
    );
  });
}

for (const status of [0, 1, 7]) {
  test(`the command that exits with ${status} gives ${status}`, async () => {
    const { code } = await machine.result(
      machine.menisk("run", "--", "/bin/sh", "-c", `exit ${status}`),
    );
    expect(code).toBe(status);
  });
}

/**
 * Logs each TERM it hears and force-quits on a second one. It never ends on its own: the stop's KILL ends it after
 * the grace, so every TERM given before is heard, however slow the machine.
 */
const FORCES_ON_SECOND_TERM = `
const fs = require("fs");
let heard = 0;
const log = (text) => fs.appendFileSync(process.env.LOG, text + "\\n");
process.on("SIGTERM", () => {
  log("term");
  if (++heard > 1) { log("forced"); process.exit(1); }
});
log("ready");
setInterval(() => {}, 1000);
`;

/** The TERMs a job that holds another job gives its inner command: one per `menisk run`. */
const TERMS_PER_NESTED_STOP = 2;

/**
 * Logs each TERM it hears, and ends at the last one it is owed. No clock: a TERM that does not come as a second
 * one is ended by the stop's KILL after the grace, whatever the machine.
 */
const COUNTS_TERM = `
const fs = require("fs");
let heard = 0;
process.on("SIGTERM", () => { fs.appendFileSync(process.env.LOG, "term\\n"); if (++heard === ${TERMS_PER_NESTED_STOP}) process.exit(0); });
fs.appendFileSync(process.env.LOG, "ready\\n");
setInterval(() => {}, 1000);
`;

test("a TERM given to a command in a container reaches it once, so it is not forced", async () => {
  const holder = machine.menisk("run", "--", ...(await machine.program(FORCES_ON_SECOND_TERM)));
  await until(() => machine.logged().includes("ready"));
  holder.kill("SIGTERM");
  await machine.result(holder);
  expect(machine.logged()).toEqual(["ready", "term"]);
});

// The two terminal tests pass on main by design: at a terminal the wrapper never forwarded. They guard against a
// regression there, they are not a proof of the change that made a TERM reach a command in a container once.
test.skipIf(!HAS_TERMINAL_TOOL)(
  "a TERM given to the wrapper of a command at a terminal reaches it once, so it is not forced",
  async () => {
    const holder = machine.inTerminal(
      "run",
      "--",
      ...(await machine.program(FORCES_ON_SECOND_TERM)),
    );
    await until(() => machine.logged().includes("ready"));
    const wrapper = await until(() => machine.rows<{ pid: number }>("select pid from job")[0]?.pid);
    process.kill(wrapper, "SIGTERM");
    await machine.result(holder);
    expect(machine.logged()).toEqual(["ready", "term"]);
  },
);

/**
 * "Once per `menisk run`" is a bound, not a count: a signal that is not a real-time one is not queued, so two TERMs
 * given to a program that has not run between them are heard as one (the command runs at a low priority, and a busy
 * machine keeps it from running for a while). The program hears one TERM at least, and never more than one per run.
 */
function expectBoundedTerms(log: string[]): void {
  const heard = log.filter((line) => line === "term").length;
  expect(heard).toBeGreaterThanOrEqual(1);
  expect(heard).toBeLessThanOrEqual(TERMS_PER_NESTED_STOP);
}

// "Once" is per `menisk run`: the stop of an outer job gives TERM to every process it holds, the inner command
// included, and the inner `menisk run` gives it its own. The inner command hears the outer stop and its own.
test("a TERM given to a job that holds another job reaches the inner command at most once per menisk run", async () => {
  const program = await machine.program(COUNTS_TERM);
  const holder = machine.menisk("run", "--", MAIN, "run", "--", ...program);
  await until(() => machine.logged().includes("ready"));
  holder.kill("SIGTERM");
  await machine.result(holder);
  expectBoundedTerms(machine.logged());
});

test.skipIf(!HAS_TERMINAL_TOOL)(
  "a TERM given to a job at a terminal that holds another job reaches the inner command at most once per menisk run",
  async () => {
    const program = await machine.program(COUNTS_TERM);
    const holder = machine.inTerminal("run", "--", MAIN, "run", "--", ...program);
    await until(() => machine.logged().includes("ready"));
    const wrapper = await until(() => machine.rows<{ pid: number }>("select pid from job")[0]?.pid);
    process.kill(wrapper, "SIGTERM");
    await machine.result(holder);
    expectBoundedTerms(machine.logged());
  },
);
