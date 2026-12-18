import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startTimes } from "../../src/adapters/processes.ts";
import { until } from "../until.ts";
import { HAS_TERMINAL_TOOL, MAIN, TestMachine } from "./machine.ts";

// A command run the way an agent's shell tool runs it: no controlling terminal, so in a container.
setDefaultTimeout(90_000);

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine([]);
});
afterEach(() => machine.stop());

const sh = (script: string) => ["--", "/bin/sh", "-c", script];
const run = (...args: string[]) => machine.menisk("run", ...args);
const alive = (pids: number[]) => pids.filter((pid) => startTimes(pids).has(pid));
const running = async () =>
  (await machine.status()).lanes.flatMap((lane) => lane.running.map(() => lane.lane));
/** Its place is freed by the next sweep after the last of it ended, which a status makes. */
async function freed(): Promise<void> {
  for (let tries = 0; tries < 200 && (await running()).length > 0; tries++) await Bun.sleep(50);
  expect(await running()).toEqual([]);
}
const containers = () => machine.rows<{ value: string }>("select value from job_container");
const guardOf = () => Number(containers()[0]?.value.split(":")[0]);
const logged = () => machine.logged().map(Number);
const DAEMON = `perl -MPOSIX -e 'POSIX::setsid(); open F, ">>$ENV{LOG}"; print F "$$\\n"; close F; sleep 60' >/dev/null 2>&1 </dev/null &`;

describe("a command in a container", () => {
  test("is stopped at once with all it started when its wrapper is killed", async () => {
    const holder = run(
      "--cost",
      "1000",
      ...sh("echo $$ >> $LOG; sleep 60 & echo $! >> $LOG; wait"),
    );
    const pids = await until(() => machine.logged().length === 2 && logged());
    await until(() => containers().length === 1);
    process.kill(holder.pid, "SIGKILL");
    await until(() => alive(pids).length === 0);
    await freed();
  });

  test("is stopped too when the whole group of its wrapper is killed, as Codex does", async () => {
    const holder = run(
      "--cost",
      "1000",
      ...sh("echo $$ >> $LOG; sleep 60 & echo $! >> $LOG; wait"),
    );
    const pids = await until(() => machine.logged().length === 2 && logged());
    process.kill(-holder.pid, "SIGKILL");
    await until(() => alive(pids).length === 0);
    await freed();
  });

  test("is stopped when its guard is killed alone, which is not recorded as an end", async () => {
    const holder = run("--cost", "1000", ...sh("echo $$ >> $LOG; exec sleep 60"));
    const [command = 0] = await until(() => machine.logged().length === 1 && logged());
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
    const out = join(machine.home, "eof");
    const holder = run(...sh(`trap '' TERM; echo $$ >> ${out}; while :; do sleep 1; done`));
    const [command = 0] = await until(() => {
      try {
        return readFileSync(out, "utf8").trim().split("\n").map(Number);
      } catch {
        return false;
      }
    });
    const before = Date.now();
    process.kill(holder.pid, "SIGKILL");
    await until(() => alive([command]).length === 0);
    // GUARD_GRACE: TERM first, KILL after 2 s.
    expect(Date.now() - before).toBeGreaterThanOrEqual(1500);
  });

  test("keeps its place when its wrapper and its guard are both killed, and kills nothing", async () => {
    const holder = run(
      "--cost",
      "1000",
      "--timeout",
      "0.01",
      ...sh("echo $$ >> $LOG; exec sleep 120"),
    );
    const [command = 0] = await until(() => machine.logged().length === 1 && logged());
    await until(() => containers().length === 1);
    const guard = guardOf();
    process.kill(holder.pid, "SIGSTOP");
    process.kill(guard, "SIGKILL");
    process.kill(holder.pid, "SIGKILL");
    await holder.exited;
    // The sweep never stops a command by its id: it holds the place until its limit and the last wait
    // after it (30 s), and frees it then, the command left as it is.
    const next = run("--cost", "1000", "--", "true");
    await Bun.sleep(5_000);
    expect(await running()).toEqual(["large"]);
    expect((await machine.result(next)).code).toBe(0);
    expect(alive([command])).toEqual([command]);
    process.kill(command, "SIGKILL");
  });

  test("that ends normally holds nothing and kills nothing", async () => {
    const script = `${DAEMON} echo $$ >> $LOG; exit 3`;
    const { code } = await machine.result(run("--cost", "1000", ...sh(script)));
    expect(code).toBe(3);
    expect(containers()).toEqual([]);
    expect(await running()).toEqual([]);
  });

  test("lets a process that started a session of its own go, and does not hold the place for it", async () => {
    const { code } = await machine.result(run("--cost", "1000", ...sh(`${DAEMON} sleep 0.2`)));
    expect(code).toBe(0);
    const [daemon = 0] = await until(() => machine.logged().length >= 1 && logged());
    expect(alive([daemon])).toEqual([daemon]);
    expect(await running()).toEqual([]);
    const next = await machine.result(run("--cost", "1000", "--", "true"));
    expect(next.code).toBe(0);
    process.kill(daemon, "SIGKILL");
  });

  test("a job inside it does not make a container of its own", async () => {
    // Its command is started by the `menisk run` of the inner job, not by a guard of its own.
    const inner = `echo in >> $LOG; ps -o command= -p $PPID >> $LOG; sleep 60`;
    const script = `"$0" run -- /bin/sh -c '${inner}'`;
    run("--cost", "1000", "--", "/bin/sh", "-c", script, MAIN);
    await until(() => machine.logged().length === 2);
    expect(machine.logged()[1]).not.toContain("__guard");
    expect(machine.logged()[1]).toContain("run");
    expect(containers()).toHaveLength(1);
  });

  test("does not hold the descriptor its guard and wrapper talk by", async () => {
    const script = `(: >&3) 2>/dev/null && echo open >> $LOG || echo closed >> $LOG`;
    await machine.result(run(...sh(script)));
    expect(machine.logged()).toEqual(["closed"]);
  });

  test("ends by the exit status it had, and its end is written when the queue is busy for a while", async () => {
    const holder = run("--cost", "1000", ...sh("echo start >> $LOG; sleep 2; exit 5"));
    await until(() => machine.logged().length === 1);
    const db = new Database(join(machine.home, ".menisk", "queue.db"));
    db.run("begin immediate");
    // Longer than the 10 s that one attempt waits.
    await Bun.sleep(13_000);
    db.run("commit");
    db.close();
    expect((await machine.result(holder)).code).toBe(5);
    expect(await running()).toEqual([]);
  });

  test.skipIf(!HAS_TERMINAL_TOOL)("opens a terminal without taking it, on any system", async () => {
    const script = `python3 -c "import os; m, s = os.openpty(); os.close(os.open(os.ttyname(s), os.O_RDWR)); print('ok')"`;
    const { output, code } = await machine.result(run(...sh(script)));
    expect({ output, code }).toEqual({ output: "ok\n", code: 0 });
  });
});

describe("the signals a command is given", () => {
  // The first signal that reaches it is the one its wrapper received, the second one the end that follows.
  const TRAP =
    "trap 'echo int >> $LOG' INT; trap 'echo term >> $LOG; exit 9' TERM; echo ready >> $LOG; while :; do sleep 0.1; done";

  test("reach it first when its wrapper receives them, as without a wrapper", async () => {
    const holder = run(...sh(TRAP));
    await until(() => machine.logged().length === 1);
    holder.kill("SIGINT");
    const { code } = await machine.result(holder);
    expect({ code, log: machine.logged() }).toEqual({ code: 143, log: ["ready", "int", "term"] });
  });

  test.skipIf(!HAS_TERMINAL_TOOL)(
    "a terminal is told by the terminal, not by what the streams are",
    async () => {
      // At a terminal, `menisk run -- x | cat` has a pipe for its output and a terminal still: v0.2.0 way.
      const line = `${MAIN} run --cost 1000 -- /bin/sh -c 'echo ready >> $LOG; sleep 3' | cat`;
      const holder = machine.start(
        ["python3", join(import.meta.dir, "terminal.py"), "/bin/sh", "-c", line],
        {
          input: "typed",
        },
      );
      await until(() => machine.logged().length === 1);
      expect(containers()).toEqual([]);
      expect(await running()).toEqual(["large"]);
      await machine.result(holder);
    },
  );

  test.skipIf(!HAS_TERMINAL_TOOL)("are typed on a terminal, which keeps its own way", async () => {
    const holder = machine.inTerminal("run", ...sh(TRAP));
    await until(() => machine.logged().length === 1);
    // Ctrl-C reaches the command from the terminal itself, then the wrapper stops it.
    const typed = holder.stdin as unknown as { write(text: string): void; flush(): unknown };
    typed.write("\x03");
    await typed.flush();
    await machine.result(holder);
    expect(machine.logged().slice(0, 2)).toEqual(["ready", "int"]);
    expect(containers()).toEqual([]);
  });
});
