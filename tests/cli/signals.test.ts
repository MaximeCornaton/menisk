import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { constants } from "node:os";
import { join } from "node:path";
import { onWindows } from "../../src/adapters/system.ts";
import { SH } from "../children.ts";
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

// A signal that ends a process does not exist on Windows: it ends by an exit code, whose values are the ones below.
for (const name of onWindows ? [] : SIGNALS) {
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
    const { code } = await machine.result(machine.menisk("run", "--", SH, "-c", `exit ${status}`));
    expect(code).toBe(status);
  });
}

/** Cleans up for 2 s on a first TERM, and force-quits on a second one: each TERM it hears is logged. */
const FORCES_ON_SECOND_TERM = `
const fs = require("fs");
let heard = 0;
const log = (text) => fs.appendFileSync(process.env.LOG, text + "\\n");
process.on("SIGTERM", () => {
  log("term");
  if (++heard > 1) { log("forced"); process.exit(1); }
  setTimeout(() => { log("clean"); process.exit(0); }, 2000);
});
log("ready");
setInterval(() => {}, 1000);
`;

/** Logs each TERM it hears, and ends 1.5 s after the first. */
const COUNTS_TERM = `
const fs = require("fs");
process.on("SIGTERM", () => { fs.appendFileSync(process.env.LOG, "term\\n"); setTimeout(() => process.exit(0), 1500); });
fs.appendFileSync(process.env.LOG, "ready\\n");
setInterval(() => {}, 1000);
`;

/** What the program logged once it ended: polled, never waited for a fixed time. */
const ended = (machine: TestMachine) =>
  until(
    () =>
      machine.logged().some((line) => line === "clean" || line === "forced") && machine.logged(),
  );

// Windows has no TERM: a stop there is TerminateProcess, and the grace is the one of the container (see docs/architecture.md).
test.skipIf(onWindows)(
  "a TERM given to a command in a container reaches it once, so it is not forced",
  async () => {
    const program = join(machine.home, "forces.js");
    await Bun.write(program, FORCES_ON_SECOND_TERM);
    const holder = machine.menisk("run", "--", process.execPath, program);
    await until(() => machine.logged().includes("ready"));
    holder.kill("SIGTERM");
    expect(await ended(machine)).toEqual(["ready", "term", "clean"]);
    await machine.result(holder);
  },
);

// The two terminal tests pass on main by design: at a terminal the wrapper never forwarded. They guard against a
// regression there, they are not a proof of the change that made a TERM reach a command in a container once.
test.skipIf(!HAS_TERMINAL_TOOL || onWindows)(
  "a TERM given to the wrapper of a command at a terminal reaches it once, so it is not forced",
  async () => {
    const program = join(machine.home, "forces.js");
    await Bun.write(program, FORCES_ON_SECOND_TERM);
    const holder = machine.inTerminal("run", "--", process.execPath, program);
    await until(() => machine.logged().includes("ready"));
    const wrapper = await until(() => machine.rows<{ pid: number }>("select pid from job")[0]?.pid);
    process.kill(wrapper, "SIGTERM");
    expect(await ended(machine)).toEqual(["ready", "term", "clean"]);
    await machine.result(holder);
  },
);

// "Once" is per `menisk run`: the stop of an outer job gives TERM to every process it holds, the inner command
// included, and the inner `menisk run` gives it its own. The inner command hears the outer stop and its own.
test.skipIf(onWindows)(
  "a TERM given to a job that holds another job reaches the inner command once per menisk run",
  async () => {
    const program = join(machine.home, "counts.js");
    await Bun.write(program, COUNTS_TERM);
    const holder = machine.menisk("run", "--", MAIN, "run", "--", process.execPath, program);
    await until(() => machine.logged().includes("ready"));
    holder.kill("SIGTERM");
    await machine.result(holder);
    expect(machine.logged().filter((line) => line === "term")).toHaveLength(2);
  },
);

test.skipIf(!HAS_TERMINAL_TOOL || onWindows)(
  "a TERM given to a job at a terminal that holds another job reaches the inner command once per menisk run",
  async () => {
    const program = join(machine.home, "counts.js");
    await Bun.write(program, COUNTS_TERM);
    const holder = machine.inTerminal("run", "--", MAIN, "run", "--", process.execPath, program);
    await until(() => machine.logged().includes("ready"));
    const wrapper = await until(() => machine.rows<{ pid: number }>("select pid from job")[0]?.pid);
    process.kill(wrapper, "SIGTERM");
    await machine.result(holder);
    expect(machine.logged().filter((line) => line === "term")).toHaveLength(2);
  },
);
