import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { namedProcesses } from "../../src/adapters/processes.ts";
import { present } from "../../src/domain/present.ts";
import { BYTES_PER_GB } from "../../src/domain/units.ts";
import { lateStarter } from "../late-starter.ts";
import { readyScript } from "../ready-script.ts";
import { alive } from "../support.ts";
import { until } from "../until.ts";
import {
  HAS_TERMINAL_TOOL,
  MAIN,
  MEASURED,
  sh,
  TestMachine,
  UNTIL_ENDED,
  untilThere,
} from "./machine.ts";

// A command run the way an agent's shell tool runs it: no controlling terminal, so in a container.

/** Milliseconds the queue stays held past the first attempt of the job's end, so that attempt fails. */
const PAST_ONE_ATTEMPT = 3_000;

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine([]);
});
afterEach(() => machine.stop());

const run = (...args: string[]) => machine.menisk("run", ...args);
const running = async () =>
  (await machine.status()).lanes.flatMap((lane) => lane.running.map(() => lane.lane));
/** Its place is freed by the next sweep after the last of it ended, which a status makes. */
async function freed(): Promise<void> {
  for (let tries = 0; tries < 200 && (await running()).length > 0; tries++) await Bun.sleep(50);
  expect(await running()).toEqual([]);
}
/** Where the jobs that run keep their processes: written before a contained command starts, removed when its job ends. */
const containers = () => machine.rows<{ value: string }>("select value from job_container");
/** One job runs in the queue, and no container was made for it. */
async function runsWithoutContainer(): Promise<void> {
  expect(await running()).toHaveLength(1);
  expect(containers()).toEqual([]);
}
/** The rows of the queue: an id names one job for ever. */
const places = () => machine.rows<{ id: number }>("select id from job");
const guardOf = () => Number(containers()[0]?.value.split(":")[0]);
const logged = () => machine.logged().map(Number);
const queue = () => new Database(join(machine.home, ".menisk", "queue.db"));

// How long a machine takes to set a job up is not known: nothing may end the job before the test has seen
// what it needs. So a job says it is ready, by a line it logs, and the test decides when it ends.
/** The pids logged, once there are `lines` of them. */
const ready = (lines: number) => until(() => machine.logged().length >= lines && logged());
/** As `ready`, then long enough for the memory of what is ready to have been measured. */
async function measured(lines: number): Promise<number[]> {
  const pids = await ready(lines);
  await Bun.sleep(MEASURED);
  return pids;
}
/** The one of these pids that lives and runs `perl`: a pid logged by a shell that has ended may be a stranger's by now. */
const livePerl = (pids: number[]) =>
  namedProcesses().find(({ pid, path }) => pids.includes(pid) && basename(path) === "perl")?.pid;
const DAEMON = `perl -MPOSIX -e 'POSIX::setsid(); open F, ">>$ENV{LOG}"; print F "$$\\n"; close F; sleep 60' >/dev/null 2>&1 </dev/null &`;

describe("a command in a container", () => {
  test("is stopped at once with all it started when its wrapper is killed", async () => {
    const holder = run(
      "--cost",
      "1000",
      ...sh("echo $$ >> $LOG; sleep 60 & echo $! >> $LOG; wait"),
    );
    const pids = await ready(2);
    await until(() => containers().length === 1);
    process.kill(holder.pid, "SIGKILL");
    await until(() => alive(pids).length === 0);
    await freed();
  });

  // A child in a session of its own that ignores TERM: only the force reaches it, after the shell that started it
  // has ended or not, and the guard must still be there to do it (its own group is the last one forced).
  const STUBBORN = `perl -MPOSIX -e 'POSIX::setsid(); $SIG{TERM}="IGNORE"; open F, ">>$ENV{LOG}"; print F "$$\\n"; close F; sleep 60' >/dev/null 2>&1 </dev/null &`;

  test("is forced to the last, a child in a session of its own that ignores TERM included, when its wrapper is killed", async () => {
    const script = readyScript({ setUp: "trap '' TERM", say: STUBBORN, goesOn: "wait" });
    const holder = run("--cost", "1000", ...sh(script));
    const [child = 0] = await ready(1);
    await until(() => containers().length === 1);
    process.kill(holder.pid, "SIGKILL");
    await until(() => alive([child]).length === 0);
    await freed();
  });

  test("that is killed during its own stop leaves what the stop found to the sweeps, which force it", async () => {
    const holder = run("--cost", "1000", ...sh(`${STUBBORN} wait`));
    const [child = 0] = await ready(1);
    await until(() => containers().length === 1);
    process.kill(holder.pid, "SIGTERM");
    await until(() => machine.rows("select job_id from job_stop").length === 1);
    process.kill(holder.pid, "SIGKILL");
    await holder.exited;
    // The child is alone in a session nobody leads now: only the row of the stop still names it.
    expect(await running()).toEqual(["large"]);
    // Each status is a sweep: the KILL is due a grace after the TERM the wrapper gave.
    await until(async () => (await running()).length === 0);
    expect(alive([child])).toEqual([]);
  });

  test("is forced to the last, what a child starts in yet another session after the TERM included, when its wrapper is killed", async () => {
    const holder = run("--cost", "1000", ...sh(`${lateStarter("$ENV{LOG}")} & wait`));
    const [starter = 0] = await until(() => machine.logged().length === 1 && logged());
    await until(() => containers().length === 1);
    process.kill(holder.pid, "SIGKILL");
    const both = await until(() => machine.logged().length === 2 && logged());
    expect(both).toContain(starter);
    await until(() => alive(both).length === 0);
    await freed();
  });

  test("is stopped too when the whole group of its wrapper is killed, as Codex does", async () => {
    const holder = run(
      "--cost",
      "1000",
      ...sh("echo $$ >> $LOG; sleep 60 & echo $! >> $LOG; wait"),
    );
    const pids = await ready(2);
    process.kill(-holder.pid, "SIGKILL");
    await until(() => alive(pids).length === 0);
    await freed();
  });

  test("is stopped when its guard is killed alone, which is not recorded as an end", async () => {
    const holder = run("--cost", "1000", ...sh("echo $$ >> $LOG; exec sleep 60"));
    const [command = 0] = await ready(1);
    await until(() => containers().length === 1);
    process.kill(guardOf(), "SIGKILL");
    const { code, errors } = await machine.result(holder);
    expect(code).toBe(1);
    expect(errors).toContain("guard of its container ended without a report");
    expect(alive([command])).toEqual([]);
    expect(await running()).toEqual([]);
    // Not an end it saw: it counts as neither passed nor failed, so it teaches nothing.
    expect(machine.rows<{ outcome: string }>("select outcome from history")).toEqual([
      expect.objectContaining({ outcome: "stopped" }),
    ]);
  });

  test("that ignores TERM is forced by its guard after the time to end, when its wrapper is killed", async () => {
    const script = readyScript({
      setUp: "trap '' TERM",
      say: "echo $$ >> $LOG",
      goesOn: "while :; do sleep 1; done",
    });
    const holder = run(...sh(script));
    const [command = 0] = await ready(1);
    const before = Date.now();
    process.kill(holder.pid, "SIGKILL");
    await until(() => alive([command]).length === 0);
    // GUARD_GRACE: TERM first, KILL after 2 s.
    expect(Date.now() - before).toBeGreaterThanOrEqual(1500);
  });

  test("is stopped by the sweep, once its limit and the last wait have passed, when its wrapper and its guard are both killed", async () => {
    const script = readyScript({
      setUp: "trap '' TERM; sleep 120 &",
      say: "echo $$ >> $LOG; echo $! >> $LOG",
      goesOn: "wait",
    });
    const holder = run("--cost", "1000", ...sh(script));
    const pids = await ready(2);
    await until(() => containers().length === 1);
    const guard = guardOf();
    process.kill(holder.pid, "SIGSTOP");
    process.kill(guard, "SIGKILL");
    process.kill(holder.pid, "SIGKILL");
    await holder.exited;
    // Its limit is given now that nobody watches it: one given at its start could pass before that.
    const db = queue();
    db.run("update job set timeout = 0.01");
    db.close();
    // Nobody watches it: its place is held for the limit and the last wait after it (30 s). The next job
    // waits for it, and the sweep that frees the place stops what is left, the whole of it.
    const next = run("--cost", "1000", "--", "true");
    await Bun.sleep(5_000);
    expect(await running()).toEqual(["large"]);
    expect(alive(pids)).toEqual(pids);
    expect((await machine.result(next)).code).toBe(0);
    await until(() => alive(pids).length === 0);
  });

  test("that ends normally holds nothing and kills nothing", async () => {
    const script = `${DAEMON} echo $$ >> $LOG; exit 3`;
    const { code } = await machine.result(run("--cost", "1000", ...sh(script)));
    expect(code).toBe(3);
    expect(containers()).toEqual([]);
    expect(await running()).toEqual([]);
    // The daemon is the command's own to leave, and the test's to end: the shell and the daemon each logged a pid.
    const pids = await ready(2);
    const daemon = livePerl(pids);
    if (daemon === undefined) throw new Error("the daemon did not outlive its command");
    process.kill(daemon, "SIGKILL");
  });

  test("lets a process that started a session of its own go, and does not hold the place for it", async () => {
    const { code } = await machine.result(run("--cost", "1000", ...sh(`${DAEMON} sleep 0.2`)));
    expect(code).toBe(0);
    const [daemon = 0] = await ready(1);
    expect(alive([daemon])).toEqual([daemon]);
    expect(await running()).toEqual([]);
    const next = await machine.result(run("--cost", "1000", "--", "true"));
    expect(next.code).toBe(0);
    process.kill(daemon, "SIGKILL");
  });

  /**
   * Bytes that tell a process from the rest of its job: the shells of these tests weigh some MB. No more, since a
   * machine that has none free takes seconds to find hundreds of MB.
   */
  const TAKEN = 50_000_000;
  /**
   * Takes that memory, then says so by its pid. The size is a variable: perl computes a constant string while it reads
   * the script, so before its first step.
   */
  const TAKES_MEMORY = `$size = ${TAKEN}; $x = "a" x $size; open F, ">>$ENV{LOG}"; print F "$$\\n"; close F; sleep 60`;
  // What a test runner does: a child that starts a session of its own while its parent is still there.
  const CHILD = `perl -MPOSIX -e 'POSIX::setsid(); ${TAKES_MEMORY}' >/dev/null 2>&1 </dev/null &`;
  // What a daemon does. It is the job's own as long as its parent lives, so it takes its memory only after that.
  const LEAVES = `perl -MPOSIX -e '$parent = $$; exit if fork; POSIX::setsid(); select(undef, undef, undef, 0.01) while getppid() == $parent; ${TAKES_MEMORY}' >/dev/null 2>&1 </dev/null`;

  test("counts a child that started a session of its own while its parent lives, and stops it with the job", async () => {
    const holder = run("--cost", "1", ...sh(`${CHILD} echo $! >> $LOG; wait`));
    const [child = 0] = await measured(2);
    holder.kill("SIGTERM");
    const { code } = await machine.result(holder);
    expect(code).not.toBe(0);
    await until(() => alive([child]).length === 0);
    const [{ peak = 0 } = {}] = machine.rows<{ peak: number }>("select peak from history");
    expect(peak).toBeGreaterThan(TAKEN / BYTES_PER_GB);
  });

  test.each(["SIGINT", "SIGTERM"] as const)(
    "stops that child when its wrapper receives %s",
    async (signal) => {
      const holder = run("--cost", "1000", ...sh(`${CHILD} wait`));
      const [child = 0] = await ready(1);
      holder.kill(signal);
      await machine.result(holder);
      await until(() => alive([child]).length === 0);
      await freed();
    },
  );

  test("gives INT to the group of the command only, not to the groups of what it started", async () => {
    const child = `perl -MPOSIX -e 'POSIX::setsid(); $SIG{INT}=sub{ open F, ">>$ENV{LOG}"; print F "childint\\n"; close F }; $SIG{TERM}=sub{ exit 0 }; open F, ">>$ENV{LOG}"; print F "childready\\n"; close F; sleep 60' >/dev/null 2>&1 </dev/null &`;
    const program = await machine.program({
      term: "ignored",
      ends: { signal: "SIGINT", marker: "int", status: 0 },
    });
    const holder = run(...sh(`${child} exec "$@"`, ...program));
    await ready(2);
    holder.kill("SIGINT");
    await machine.result(holder);
    expect(machine.logged()).not.toContain("childint");
    expect(machine.logged()).toContain("int");
  });

  test("lets a daemon that left by a double fork go, and does not count it", async () => {
    const holder = run("--cost", "1", ...sh(`${LEAVES}; ${UNTIL_ENDED}`));
    const [daemon = 0] = await measured(1);
    machine.endJob();
    expect((await machine.result(holder)).code).toBe(0);
    expect(alive([daemon])).toEqual([daemon]);
    process.kill(daemon, "SIGKILL");
    const [{ peak = 1 } = {}] = machine.rows<{ peak: number }>("select peak from history");
    expect(peak).toBeLessThan(TAKEN / BYTES_PER_GB);
  });

  test("a job started inside it, when its run, its guard and its command are all killed, is still inside its place", async () => {
    // What is left of the job ignores its end, then starts a job of its own when told.
    const nested = `"$1" run -- /bin/sh -c "echo nested >> $LOG" >/dev/null 2>&1`;
    const left = readyScript({
      setUp: `trap "" TERM HUP INT`,
      say: "echo left >> $LOG",
      goesOn: `${untilThere("$LOG.go")}; ${nested}`,
    });
    const script = `echo $$ >> $LOG; (${left}) & wait`;
    const holder = run("--cost", "1000", ...sh(script, MAIN));
    await ready(2);
    await until(() => containers().length === 1);
    const held = places();
    const [command] = logged();
    const guard = guardOf();
    // Stopped first, so that it does not stop the job when its run is gone.
    process.kill(guard, "SIGSTOP");
    process.kill(holder.pid, "SIGKILL");
    await holder.exited;
    process.kill(guard, "SIGKILL");
    process.kill(present(command, "pid of the command"), "SIGKILL");
    writeFileSync(`${machine.log}.go`, "");
    // Its row holds the whole lane: a job that took it for another's would wait behind it.
    await until(() => machine.logged().includes("nested"));
    // And it ran inside that place, which is still the only one.
    expect(places()).toEqual(held);
    expect(containers()).toHaveLength(1);
  });

  test("a job inside it does not make a container of its own", async () => {
    // Its command is started by the `menisk run` of the inner job, not by a guard of its own.
    const inner = `echo in >> $LOG; ps -o command= -p $PPID >> $LOG; sleep 60`;
    const script = `"$1" run -- /bin/sh -c '${inner}'`;
    run("--cost", "1000", ...sh(script, MAIN));
    await ready(2);
    expect(machine.logged()[1]).not.toContain("__guard");
    expect(machine.logged()[1]).toContain("run");
    expect(containers()).toHaveLength(1);
  });

  test("does not hold the descriptor its guard and wrapper talk by", async () => {
    const script = `(: >&3) 2>/dev/null && echo open >> $LOG || echo closed >> $LOG`;
    await machine.result(run(...sh(script)));
    expect(machine.logged()).toEqual(["closed"]);
  });

  test("does not hold the descriptors the job's streams wait on in its guard", async () => {
    const script = `for fd in 3 4 5 6 7; do (: >&$fd) 2>/dev/null && echo open$fd >> $LOG; done; echo checked >> $LOG`;
    await machine.result(run(...sh(script)));
    expect(machine.logged()).toEqual(["checked"]);
  });

  test("keeps the streams of the job as they were: input, output and errors", async () => {
    const script = 'read line; echo "out:$line"; echo err >&2; exit 3';
    const child = machine.start([MAIN, "run", ...sh(script)], { input: "typed\n" });
    expect(await machine.result(child)).toEqual({
      output: "out:typed\n",
      errors: "err\n",
      code: 3,
    });
  });

  test("ends by the exit status it had, and its end is written when the queue is busy for a while", async () => {
    const holder = run("--cost", "1000", ...sh(`echo $$ >> $LOG; ${UNTIL_ENDED}; exit 5`));
    const [command = 0] = await ready(1);
    const db = queue();
    try {
      // Held as a writer of the product holds it: exclusive from the start, so the commit never waits for a reader.
      db.run("begin exclusive");
      machine.endJob();
      await until(() => alive([command]).length === 0);
      await Bun.sleep(PAST_ONE_ATTEMPT);
      db.run("commit");
    } finally {
      db.close();
    }
    expect((await machine.result(holder)).code).toBe(5);
    expect(await running()).toEqual([]);
    // The end is written once the queue is free again: the history keeps the run, so it was not given up.
    expect(machine.rows<{ outcome: string }>("select outcome from history")).toHaveLength(1);
  });

  test.skipIf(!HAS_TERMINAL_TOOL)("opens a terminal without taking it, on any system", async () => {
    const script = `python3 -c "import os; m, s = os.openpty(); os.close(os.open(os.ttyname(s), os.O_RDWR)); print('ok')"`;
    const { output, code } = await machine.result(run(...sh(script)));
    expect({ output, code }).toEqual({ output: "ok\n", code: 0 });
  });
});

describe("the signals a command is given", () => {
  test.each([
    ["SIGINT", 4],
    ["SIGHUP", 5],
  ] as const)(
    "%s given to the group of its guard reaches the command, which ends by itself",
    async (signal, status) => {
      // A TERM is logged: the exact log below fails on one nobody should give.
      const program = await machine.program({
        term: "logged",
        ends: { signal, marker: "caught", status },
      });
      const holder = run("--", ...program);
      await ready(1);
      await until(() => containers().length === 1);
      process.kill(-guardOf(), signal);
      const { code, errors } = await machine.result(holder);
      // The status of the command itself, and no "unwatched": the guard lived to report it.
      expect({ code, log: machine.logged() }).toEqual({ code: status, log: ["ready", "caught"] });
      expect(errors).not.toContain("guard of its container ended without a report");
    },
  );

  // The program writes its marker on the INT and ends. The TERM that follows the forwarded INT is ignored, so
  // however the two signals meet, the program handles the INT and the log is exact.
  const handlesInt = () =>
    machine.program({ term: "ignored", ends: { signal: "SIGINT", marker: "int", status: 9 } });

  test("reach it first when its wrapper receives them, as without a wrapper", async () => {
    const holder = run("--", ...(await handlesInt()));
    await ready(1);
    holder.kill("SIGINT");
    const { code } = await machine.result(holder);
    expect({ code, log: machine.logged() }).toEqual({ code: 143, log: ["ready", "int"] });
  });

  test.skipIf(!HAS_TERMINAL_TOOL)(
    "a terminal is told by the terminal, not by what the streams are",
    async () => {
      // At a terminal, `menisk run -- x | cat` has a pipe for its output and a terminal still: v0.2.0 way.
      const line = `${MAIN} run --cost 1000 -- /bin/sh -c 'echo ready >> $LOG; ${UNTIL_ENDED}' | cat`;
      const holder = machine.inTerminalRunning(["/bin/sh", "-c", line]);
      await ready(1);
      await runsWithoutContainer();
      machine.endJob();
      await machine.result(holder);
    },
  );

  test.skipIf(!HAS_TERMINAL_TOOL)("are typed on a terminal, which keeps its own way", async () => {
    const holder = machine.inTerminal("run", "--", ...(await handlesInt()));
    await ready(1);
    await runsWithoutContainer();
    // Ctrl-C reaches the command from the terminal itself, then the wrapper stops it.
    const typed = holder.stdin;
    typed.write("\x03");
    await typed.flush();
    await machine.result(holder);
    // The INT came from the terminal to the group of the command: a command moved to its own group would not log it.
    expect(machine.logged()).toEqual(["ready", "int"]);
  });

  const type = async (holder: ReturnType<typeof machine.inTerminal>, text: string) => {
    const typed = holder.stdin;
    typed.write(text);
    await typed.flush();
  };

  test.skipIf(!HAS_TERMINAL_TOOL)(
    "what is typed reaches the command, as before containers",
    async () => {
      const holder = machine.inTerminal(
        "run",
        ...sh("echo ready >> $LOG; read line; echo got:$line >> $LOG"),
      );
      await ready(1);
      await runsWithoutContainer();
      await type(holder, "hello\n");
      expect((await machine.result(holder)).code).toBe(0);
      expect(machine.logged()).toEqual(["ready", "got:hello"]);
    },
  );

  test.skipIf(!HAS_TERMINAL_TOOL)(
    "Ctrl-Z is the terminal's: the command runs on, as without a wrapper, and still reads",
    async () => {
      const holder = machine.inTerminal(
        "run",
        ...sh("echo ready >> $LOG; read line; echo got:$line >> $LOG"),
      );
      await ready(1);
      await type(holder, "\x1a");
      await Bun.sleep(500);
      await type(holder, "hello\n");
      expect((await machine.result(holder)).code).toBe(0);
      expect(machine.logged()).toEqual(["ready", "got:hello"]);
    },
  );
});
