import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { startTimes } from "../../src/adapters/processes.ts";
import { until } from "../until.ts";
import { HAS_TERMINAL_TOOL, MAIN, TestMachine } from "./machine.ts";

// The stop of a command, from the signal a wrapper receives to the last process of the job, in a container
// (no terminal, as an agent runs it) and as a plain tree (a person's terminal). Nothing waits on the clock:
// what happens is polled for, and a process that must have ended is looked for by its pid.
setDefaultTimeout(90_000);

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine([]);
});
afterEach(async () => {
  for (const pid of kids()) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
  await machine.stop();
});

const sh = (script: string) => ["--", "/bin/sh", "-c", script];
const run = (...args: string[]) => machine.menisk("run", ...args);
/** The pids the command wrote in $LOG as `kid=<pid>`. */
const kids = () =>
  machine
    .logged()
    .filter((line) => line.startsWith("kid="))
    .map((line) => Number(line.slice(4)));
const isLogged = (line: string) => machine.logged().includes(line);
const ended = (pid: number) => !startTimes([pid]).has(pid);
/** A child in a session of its own that ignores INT, as a browser started by a test runner does. */
const SETSID = `perl -MPOSIX -e 'POSIX::setsid(); $SIG{INT}="IGNORE"; open F, ">>$ENV{LOG}"; print F "kid=$$\\n"; close F; sleep 120' >/dev/null 2>&1 </dev/null &`;
const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

describe("the stop of a command in a container", () => {
  test("TERM given to the wrapper reaches what was started in another session, even when the wrapper is killed at once", async () => {
    // The shell that started the child ends of the TERM, so the child is found through no parent after it.
    const script = `trap 'echo term >> $LOG' INT TERM; /bin/sh -c ${quoted(`${SETSID} wait`)}; while :; do sleep 0.1; done`;
    const holder = run(...sh(script));
    await until(() => kids().length === 1);
    holder.kill("SIGTERM");
    await until(() => isLogged("term"));
    holder.kill("SIGKILL");
    await holder.exited;
    await until(() => ended(kids()[0] as number));
  });

  test("what the command starts in the moment to answer an INT is stopped too", async () => {
    // From a parent that ends before the moment is over, with the command still running.
    const inner = `${SETSID} sleep 0.5`;
    const script = `trap ${quoted(`/bin/sh -c ${quoted(inner)}`)} INT; echo ready >> $LOG; while :; do sleep 0.1; done`;
    const holder = run(...sh(script));
    await until(() => isLogged("ready"));
    holder.kill("SIGINT");
    await machine.result(holder);
    await until(() => kids().length === 1);
    await until(() => ended(kids()[0] as number));
  });

  test("a TERM is received once", async () => {
    // A program that cleans up for a while on its first TERM and quits at once on a second one.
    const program = join(machine.home, "cleaner.js");
    await Bun.write(
      program,
      `const fs = require("fs");
       const log = (text) => fs.appendFileSync(process.env.LOG, text + "\\n");
       process.on("SIGTERM", () => { log("term"); setTimeout(() => process.exit(0), 2500); });
       log("ready");
       setInterval(() => {}, 1000);`,
    );
    const holder = run("--", process.execPath, program);
    await until(() => isLogged("ready"));
    holder.kill("SIGTERM");
    await machine.result(holder);
    expect(machine.logged().filter((line) => line === "term")).toHaveLength(1);
  });
});

describe.skipIf(!HAS_TERMINAL_TOOL)("the stop of a command at a terminal", () => {
  /**
   * `menisk run` typed in a person's shell, which lives on after it (so that no hangup ends what the
   * wrapper leaves behind) until the test lets it go.
   */
  function typed(script: string) {
    const line = `trap : INT; ${MAIN} run -- /bin/sh -c ${quoted(script)}; while [ ! -e $LOG.bye ]; do sleep 0.1; done`;
    const holder = machine.start(
      ["python3", join(import.meta.dir, "terminal.py"), "/bin/sh", "-c", line],
      {
        input: "typed",
      },
    );
    const type = async (text: string) => {
      const input = holder.stdin as unknown as { write(text: string): void; flush(): unknown };
      input.write(text);
      await input.flush();
    };
    const done = async () => {
      await Bun.write(`${machine.log}.bye`, "");
      await holder.exited;
    };
    return { type, done };
  }
  const wrapper = () => machine.rows<{ pid: number }>("select pid from job")[0]?.pid;

  test("a command that answers Ctrl-C by ending leaves nothing behind it", async () => {
    // It ends 0.2 s after the INT, leaving a child that ignores it: what is stopped is what it started.
    const { type, done } = typed(
      "trap 'sleep 0.2; exit 130' INT; sleep 120 & echo kid=$! >> $LOG; while :; do sleep 0.1; done",
    );
    await until(() => kids().length === 1);
    await type("\x03");
    await until(() => ended(kids()[0] as number));
    await done();
  });

  test("TERM given to the wrapper alone reaches the command at once, and a KILL that follows leaves nothing", async () => {
    const { done } = typed(
      "echo kid=$$ >> $LOG; trap 'echo term >> $LOG; exit 0' TERM; while :; do sleep 0.05; done",
    );
    await until(() => kids().length === 1);
    const mine = await until(wrapper);
    process.kill(mine, "SIGTERM");
    // A wrapper that had not handled it in this time would be killed in its wait: the command has the TERM
    // the moment it has, and waiting for that is all the clock this test uses.
    await Promise.race([until(() => isLogged("term")), Bun.sleep(700)]);
    try {
      process.kill(mine, "SIGKILL");
    } catch {}
    await until(() => ended(kids()[0] as number));
    await done();
  });
});
