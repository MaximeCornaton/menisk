import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { constants } from "node:os";
import { exitCodeOf } from "../../src/domain/signals.ts";
import { SH } from "../children.ts";
import { onWindows, SIGNALS_REACH } from "../platform.ts";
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
] as const;

/** What a shell reports of a command it ran: 128 and the number of the signal that ended it. */
async function direct(script: string): Promise<number> {
  const child = Bun.spawn(["/bin/sh", "-c", `/bin/sh -c '${script}'; echo $?`], {
    detached: true,
    stdout: "pipe",
    stderr: "ignore",
  });
  return Number((await new Response(child.stdout).text()).trim());
}

// A signal that ends a process does not exist on Windows: it ends by an exit code, which the loop below gives.
for (const name of onWindows ? [] : SIGNALS) {
  test(`the command that ends by SIG${name} ends the same with and without a container`, async () => {
    const script = `kill -s ${name} $$`;
    const { code } = await machine.result(machine.menisk("run", "--", "/bin/sh", "-c", script));
    expect(code).toBe(await direct(script));
    expect(code).toBe(128 + constants.signals[`SIG${name}`]);
  });
}

for (const status of [0, 1, 7]) {
  test(`the command that exits with ${status} gives ${status}`, async () => {
    const { code } = await machine.result(machine.menisk("run", "--", SH, "-c", `exit ${status}`));
    expect(code).toBe(status);
  });
}

// Windows has no TERM to give or to hear: a stop there ends the process outright.
const posixTest = test.skipIf(!SIGNALS_REACH);

// A program that logs each TERM it hears: a TERM given twice by one `menisk run` shows as two lines.
const LOGS_TERM = { term: "logged" } as const;
const ENDS_ON_TERM = { term: "ends" } as const;

posixTest("a TERM given to a command in a container is heard once", async () => {
  const holder = machine.menisk("run", "--", ...(await machine.program(LOGS_TERM)));
  await until(() => machine.logged().includes("ready"));
  holder.kill("SIGTERM");
  await machine.result(holder);
  expect(machine.logged()).toEqual(["ready", "term"]);
});

// The two terminal tests pass on main by design: at a terminal the wrapper never forwarded. They guard against a
// regression there, they are not a proof of the change that made a TERM reach a command in a container once.
test.skipIf(!HAS_TERMINAL_TOOL)(
  "a TERM given to the wrapper of a command at a terminal is heard once",
  async () => {
    const holder = machine.inTerminal("run", "--", ...(await machine.program(LOGS_TERM)));
    await until(() => machine.logged().includes("ready"));
    const wrapper = await until(() => machine.rows<{ pid: number }>("select pid from job")[0]?.pid);
    process.kill(wrapper, "SIGTERM");
    await machine.result(holder);
    expect(machine.logged()).toEqual(["ready", "term"]);
  },
);

// A job that holds another job ends the inner command by TERM. How many TERMs it is given, one per `menisk run`,
// cannot be seen here: two TERMs pending at once are delivered as one. The count is asserted where it is
// countable, in the stops (tests/adapters/processes.test.ts, tests/adapters/posix-sessions.test.ts).
posixTest(
  "a TERM given to a job that holds another job ends the inner command by TERM",
  async () => {
    const program = await machine.program(ENDS_ON_TERM);
    const holder = machine.menisk("run", "--", MAIN, "run", "--", ...program);
    await until(() => machine.logged().includes("ready"));
    holder.kill("SIGTERM");
    await machine.result(holder);
    expect(machine.logged()).toEqual(["ready", "term"]);
  },
);

test.skipIf(!HAS_TERMINAL_TOOL)(
  "a TERM given to a job at a terminal that holds another job ends the inner command by TERM",
  async () => {
    const program = await machine.program(ENDS_ON_TERM);
    const holder = machine.inTerminal("run", "--", MAIN, "run", "--", ...program);
    await until(() => machine.logged().includes("ready"));
    const wrapper = await until(() => machine.rows<{ pid: number }>("select pid from job")[0]?.pid);
    process.kill(wrapper, "SIGTERM");
    await machine.result(holder);
    expect(machine.logged()).toEqual(["ready", "term"]);
  },
);

// An agent can stop the inner `menisk run` alone: it is what gives its command the TERM, nothing else does.
posixTest("a TERM given to the inner menisk run alone ends its command by TERM", async () => {
  const program = await machine.program(ENDS_ON_TERM);
  const holder = machine.menisk("run", "--", MAIN, "run", "--", ...program);
  await until(() => machine.logged().includes("ready"));
  process.kill(machine.parentOfProgram(), "SIGTERM");
  // Waited for before the end of the job: without the TERM of the inner run, nothing ends it for a long time.
  await until(() => machine.logged().includes("term")).catch(() => undefined);
  expect(machine.logged()).toEqual(["ready", "term"]);
  expect((await machine.result(holder)).code).toBe(exitCodeOf("SIGTERM"));
});
