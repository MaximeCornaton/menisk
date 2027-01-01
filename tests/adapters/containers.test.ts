import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import { NoAnswer, RefusedFact } from "../../src/adapters/no-answer.ts";
import { startInSession } from "../../src/adapters/posix/start.ts";

import { FORCE_LANDS_WITHIN, LOOK_EVERY } from "../../src/adapters/stop.ts";
import { system } from "../../src/adapters/system.ts";
import { type Contained, NoContainer } from "../../src/domain/container.ts";
import { present } from "../../src/domain/present.ts";
import { NO_RECORD } from "../../src/domain/stop-record.ts";
import { BYTES_PER_GB, HOUR } from "../../src/domain/units.ts";
import { MAIN, runtimeOn } from "../cli/machine.ts";
import { lateStarter, stopOnceBorn } from "../late-starter.ts";
import { readyScript } from "../ready-script.ts";
import {
  alive,
  BURNS_TWICE,
  endOf,
  expectBurntTwice,
  readingAt,
  TOLD_BY_WEIGHT,
} from "../support.ts";
import { until } from "../until.ts";
import { writtenLines } from "../written.ts";

// What a container does with real processes, on the system these tests run on.
const { containers } = system;
const program = present(process.argv[1], "program in argv");
// The guard is this program started again: here that is the sources.
beforeEach(() => {
  process.argv[1] = MAIN;
});
afterAll(() => {
  process.argv[1] = program;
});

/** A program that starts a command in its container, and does nothing else. */
const START_ONLY = join(import.meta.dir, "..", "cli", "start-only.ts");

const folder = mkdtempSync(join(tmpdir(), "menisk-container-"));
afterAll(() => rmSync(folder, { recursive: true }));

const started: Contained[] = [];
const bystanders: number[] = [];
afterEach(async () => {
  for (const one of started.splice(0)) await one.stop(200, () => {}, NO_RECORD);
  for (const pid of bystanders.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
});

async function run(script: string): Promise<Contained> {
  const one = await containers.start(["/bin/sh", "-c", script], process.env, process.cwd());
  started.push(one);
  one.release();
  return one;
}
/** The pids a command wrote in a file, once there are `count` of them. */
const pidsIn =
  (file: string, count = 1) =>
  () => {
    const found = writtenLines(file).map(Number);
    return found.length >= count && found;
  };
const file = (name: string) => join(folder, name);
const members = (one: Contained) => containers.members(one.container, one.command);

describe("a container", () => {
  test("holds a command and what it starts, whatever their group, and not its guard", async () => {
    const out = file("tree");
    const one = await run(`echo $$ >> ${out}; sleep 60 & echo $! >> ${out}; wait`);
    const [command = 0, child = 0] = await until(pidsIn(out, 2));
    expect(members(one).sort()).toEqual([command, child].sort());
    expect(members(one)).not.toContain(one.container.id);
    expect(one.command.pid).toBe(one.container.id);
  });

  test("tells the processor time of its command and of what the command waited for, once it ended", async () => {
    const one = await run(BURNS_TWICE);
    expect(one.processorTime()).toBeUndefined();
    await one.exited;
    expectBurntTwice(one.processorTime());
  });

  test("is stopped with all its members, once, and nothing else", async () => {
    const out = file("stop");
    const one = await run(`echo $$ >> ${out}; sleep 60 & echo $! >> ${out}; wait`);
    const pids = await until(pidsIn(out, 2));
    const bystander = Bun.spawn(["sleep", "60"]);
    bystanders.push(bystander.pid);
    await one.stop(1000, () => {}, NO_RECORD);
    expect(alive(pids)).toEqual([]);
    expect(members(one)).toEqual([]);
    expect(alive([bystander.pid])).toEqual([bystander.pid]);
  });

  test("keeps a process that changed its process group and stops it", async () => {
    const out = file("group");
    const one = await run(
      `perl -e 'setpgrp(0, 0); print STDERR ""; open F, ">>${out}"; print F "$$\\n"; close F; sleep 60' & wait`,
    );
    const [pid = 0] = await until(pidsIn(out));
    expect(members(one)).toContain(pid);
    await one.stop(1000, () => {}, NO_RECORD);
    expect(alive([pid])).toEqual([]);
  });

  test("keeps a child that started a session of its own while its parent is a member, counts it and stops it", async () => {
    const out = file("setsid-child");
    const one = await run(
      `perl -MPOSIX -e 'POSIX::setsid(); $x = "a" x ${TOLD_BY_WEIGHT}; open F, ">>${out}"; print F "$$\\n"; close F; sleep 60' & wait`,
    );
    const [pid = 0] = await until(pidsIn(out));
    expect(members(one)).toContain(pid);
    // The child is heavy and is counted: a browser started by a test runner is what the job needs.
    expect(containers.memory(one.container, one.command).gb).toBeGreaterThan(
      TOLD_BY_WEIGHT / BYTES_PER_GB,
    );
    await one.stop(1000, () => {}, NO_RECORD);
    expect(alive([pid])).toEqual([]);
  });

  test("lets go of a daemon that left by a double fork, and does not stop it", async () => {
    const out = file("daemon");
    const one = await run(
      `(perl -MPOSIX -e 'POSIX::setsid(); open F, ">>${out}"; print F "$$\\n"; close F; sleep 60' &); sleep 60 & wait`,
    );
    const [pid = 0] = await until(pidsIn(out));
    bystanders.push(pid);
    // Its parent has ended: nothing links it to the job any more.
    expect(members(one)).not.toContain(pid);
    expect(containers.memory(one.container, one.command).gb).toBeLessThan(
      TOLD_BY_WEIGHT / BYTES_PER_GB,
    );
    await one.stop(500, () => {}, NO_RECORD);
    expect(alive([pid])).toEqual([pid]);
  });

  test("forces a member that ignores TERM after its parent was ended by the first TERM", async () => {
    const out = file("orphaned");
    const one = await run(
      `perl -MPOSIX -e 'POSIX::setsid(); $SIG{TERM}="IGNORE"; open F, ">>${out}"; print F "$$\\n"; close F; sleep 60' & wait`,
    );
    const [pid = 0] = await until(pidsIn(out));
    bystanders.push(pid);
    expect(members(one)).toContain(pid);
    await one.stop(500, () => {}, NO_RECORD);
    await until(() => alive([pid]).length === 0);
  });

  test("forces what a member starts in a session of its own during the stop, its own parent long ended", async () => {
    const out = file("late");
    const one = await run(`${lateStarter(out)} & wait`);
    const [starter = 0] = await until(pidsIn(out));
    expect(members(one)).toContain(starter);
    await stopOnceBorn(
      () => writtenLines(out).length === 2,
      (grace) => one.stop(grace, () => {}, NO_RECORD),
    );
    const [, late = 0] = await until(pidsIn(out, 2));
    bystanders.push(starter, late);
    // The stop is over once what it forced is gone: nothing is waited for here.
    expect(alive([starter, late])).toEqual([]);
  });

  test("tells the wrapper, and writes nothing itself, when the command cannot be started", async () => {
    const one = await containers.start(["/nonexistent/program"], process.env, process.cwd());
    started.push(one);
    one.release();
    expect((await one.exited)?.status).toBe(127);
    expect(one.said?.()).toBe("the command was not started: /nonexistent/program is not found");
  });

  test("tells the wrapper when its folder went away before it was asked to start", async () => {
    const lost = realpathSync(mkdtempSync(join(tmpdir(), "menisk-lost-")));
    const here = process.cwd();
    let one: Contained;
    try {
      process.chdir(lost);
      one = await containers.start(["true"], process.env, process.cwd());
    } finally {
      process.chdir(here);
    }
    started.push(one);
    rmdirSync(lost);
    one.release();
    expect((await one.exited)?.status).toBe(1);
    expect(one.said?.()).toBe(`the command was not started: the folder ${lost} is gone`);
  });

  test("is not recognised from the number of a session that has ended", async () => {
    const bystander = Bun.spawn(["sleep", "60"]);
    bystanders.push(bystander.pid);
    const stale = { kind: "session" as const, id: bystander.pid, born: "another time" };
    expect(containers.members(stale, { pid: 1, born: "x" })).toEqual([]);
  });

  // A session whose leader has ended: what is left of a job, or a stranger's once the machine has started again.
  test("is not recognised from a row born before this boot, when only members are left", async () => {
    const leader = Bun.spawn(["/bin/sh", "-c", "sleep 60 & echo $!; read _"], {
      detached: true,
      stdin: "pipe",
      stdout: "pipe",
    });
    const born = system.startOf(leader.pid) ?? "";
    const reader = leader.stdout.getReader();
    const member = Number(new TextDecoder().decode((await reader.read()).value));
    bystanders.push(member);
    await leader.stdin.end();
    await leader.exited;
    const membersBorn = (moment: string) =>
      containers.members({ kind: "session", id: leader.pid, born: moment }, { pid: 1, born: "x" });
    expect(membersBorn(born)).toEqual([member]);
    // The first microsecond of the epoch on macOS, and no boot id of Linux.
    expect(membersBorn("1")).toEqual([]);
  });

  test("tells its status once its guard reports it, and says nothing for a guard killed alone", async () => {
    const done = await run("exit 7");
    expect((await done.exited)?.status).toBe(7);

    const out = file("watched");
    const one = await run(`echo $$ >> ${out}; exec sleep 60`);
    const [command = 0] = await until(pidsIn(out));
    process.kill(one.container.id, "SIGKILL");
    // Nothing reported it: this is not an end. The command is still there to be stopped by the one who watches.
    expect(await one.exited).toBeUndefined();
    expect(alive([command])).toEqual([command]);
    await one.stop(1000, () => {}, NO_RECORD);
    expect(alive([command])).toEqual([]);
  });
});

describe("a container that cannot be made", () => {
  const program = (name: string, code: string) => {
    const path = file(name);
    writeFileSync(path, code);
    process.argv[1] = path;
  };

  test("is said when the program that starts is not a guard: it ends without a word", async () => {
    program("not-a-guard.js", "process.exit(0);");
    await expect(containers.start(["true"], process.env, process.cwd())).rejects.toBeInstanceOf(
      NoContainer,
    );
  });

  test("is said when the guard speaks another protocol", async () => {
    // The guard of an older or newer menisk answers with its exit status and nothing on the channel.
    program("other-guard.js", "process.exit(2);");
    await expect(containers.start(["true"], process.env, process.cwd())).rejects.toBeInstanceOf(
      NoContainer,
    );
  });

  test("leaves no guard behind when the guard cannot be named", async () => {
    // It never looks at its channel, so only a kill ends it.
    program("deaf-guard.js", "setInterval(() => {}, 1000);");
    let guard = 0;
    const startOf = (pid: number) => {
      guard = pid;
      bystanders.push(pid);
      throw new RefusedFact("the system refuses to tell its boot");
    };
    const { pids, memoryOf } = system;
    const reads = { pids, memoryOf, startOf, placeOf: () => undefined, ofThisBoot: () => true };
    const starting = startInSession(reads, ["true"], process.env, process.cwd());
    await expect(starting).rejects.toBeInstanceOf(NoContainer);
    await until(() => alive([guard]).length === 0);
  });

  test("leaves the streams of the job clean when the program is an older menisk that prints its help", async () => {
    // What an older binary does with a command it does not know: its help on the output, and a status.
    const old = file("old-menisk.js");
    writeFileSync(
      old,
      'for (let line = 0; line < 32; line++) console.log("menisk help line " + line); console.error("usage"); process.exit(1);',
    );
    const child = Bun.spawn([...runtimeOn(START_ONLY), "true"], {
      env: { ...process.env, GUARD_PROGRAM: old },
      stdout: "pipe",
      stderr: "pipe",
    });
    const { output, errors } = await endOf(child);
    expect({ output, errors }).toEqual({ output: "none NoContainer\n", errors: "" });
  });

  test("leaves no guard behind and starts nothing when its wrapper dies between ready and go", async () => {
    const marker = file("started");
    const child = Bun.spawn([...runtimeOn(START_ONLY), `touch ${marker}`], { stdout: "pipe" });
    const reader = child.stdout.getReader();
    const said = new TextDecoder().decode((await reader.read()).value);
    const guard = Number(said.split(" ")[1]);
    expect(said).toStartWith("ready ");
    child.kill("SIGKILL");
    await child.exited;
    await until(() => alive([guard]).length === 0);
    expect(() => readFileSync(marker)).toThrow();
  });

  test.each([
    ["is refused its start", 'throw new Error("not told")'],
    ["does not read its start this time", "return undefined"],
  ])("a guard that %s does not start the command, and is not waited for", async (_, startOf) => {
    const marker = file("begun-unnamed");
    // The guard alone fails: whoever starts it reads its start.
    program(
      "unnamed-guard.js",
      `import { guard } from ${JSON.stringify(join(import.meta.dir, "../../src/adapters/posix/guard.ts"))};
       import { PROTOCOL } from ${JSON.stringify(join(import.meta.dir, "../../src/domain/container.ts"))};
       const startOf = () => { ${startOf}; };
       await guard({ startOf }, PROTOCOL, process.argv.slice(process.argv.indexOf("--") + 1));`,
    );
    const starting = containers.start(["touch", marker], process.env, process.cwd());
    await expect(starting).rejects.toBeInstanceOf(NoContainer);
    expect(() => readFileSync(marker)).toThrow();
  });

  test("a guard that is told another protocol does not start the command", async () => {
    const marker = file("never");
    const guard = Bun.spawn([MAIN, "__guard", "999", "--", "touch", marker]);
    expect(await guard.exited).toBe(2);
    expect(() => readFileSync(marker)).toThrow();
  });
});

describe("a container stopped after a forwarded signal", () => {
  // What ignores the forwarded signal (a job in the background of a shell ignores INT, a program under nohup HUP)
  // is still asked to end with TERM, and ends at once.
  /** A member that says it was asked to end, and ends. */
  const cleansOnTerm = (out: string) => ({
    setUp: `trap 'echo term >> ${out}; exit 0' TERM`,
    say: `echo ready >> ${out}`,
    goesOn: "while :; do sleep 0.05; done",
  });
  /** `cleansOnTerm`, in a command that ignores `signal` itself. */
  const ignoring = (signal: "INT" | "HUP", out: string) => {
    const member = cleansOnTerm(out);
    return readyScript({ ...member, setUp: `trap '' ${signal}; ${member.setUp}` });
  };
  test.each([
    ["SIGINT", (out: string) => ignoring("INT", out)],
    ["SIGHUP", (out: string) => ignoring("HUP", out)],
    ["SIGINT", (out: string) => `(${readyScript(cleansOnTerm(out))}) & wait`],
  ] as const)(
    "%s: a member that ignores it still gets TERM, within one look",
    async (signal, script) => {
      const out = file(`ignored-${signal}-${randomUUID()}`);
      const one = await run(script(out));
      await until(() => writtenLines(out).includes("ready"));
      one.forward(signal);
      // A grace no test outlasts: the stop ends here only because the member had its TERM and left.
      await one.stop(HOUR, () => {}, NO_RECORD);
      expect(writtenLines(out)).toContain("term");
    },
  );
});

describe("a guard whose stop fails", () => {
  const source = (path: string) =>
    JSON.stringify(new URL(`../../src/${path}`, import.meta.url).pathname);
  /** The guard of a system whose list fails in a way that no stop expects. */
  const GUARD = `
    import { guard } from ${source("adapters/posix/guard.ts")};
    import { system } from ${source("adapters/system.ts")};
    import { PROTOCOL } from ${source("domain/container.ts")};
    const pids = () => { throw new Error("injected"); };
    const reads = { pids, startOf: system.startOf, placeOf: () => undefined };
    await guard(reads, PROTOCOL, process.argv.slice(1));
    process.exit(0);
  `;
  /** Its wrapper, a process to kill: the guard sees it gone when its end of the channel closes with it. */
  const WRAPPER = `
    import { Channel } from ${source("adapters/posix/channel.ts")};
    const [program, ...command] = process.argv.slice(1);
    const guard = Bun.spawn([process.execPath, "-e", program, ...command], {
      detached: true,
      // The channel, then what a wrapper hands the job as its output and errors.
      stdio: ["ignore", "inherit", "inherit", "pipe", 2, 2],
    });
    const channel = new Channel(guard.stdio[3]);
    await channel.next();
    channel.tell("go\\n");
    console.log(guard.pid);
    await Bun.sleep(60_000);
  `;

  test("still forces its whole group once its wrapper has gone", async () => {
    const out = file("failing-stop");
    const script = readyScript({
      setUp: "trap '' TERM",
      say: `echo $$ >> ${out}`,
      goesOn: "while :; do sleep 0.05; done",
    });
    const wrapper = Bun.spawn([process.execPath, "-e", WRAPPER, GUARD, "/bin/sh", "-c", script], {
      stdout: "pipe",
      stderr: "inherit",
    });
    bystanders.push(wrapper.pid);
    const told = await wrapper.stdout.getReader().read();
    bystanders.push(-Number(new TextDecoder().decode(told.value)));
    const [pid = 0] = await until(pidsIn(out));
    wrapper.kill("SIGKILL");
    await until(() => alive([pid]).length === 0);
  });
});

describe("a container whose processes cannot be listed", () => {
  /** Longer than what a stop adds for its KILL, so that a second grace shows. */
  const GRACE = 2 * FORCE_LANDS_WITHIN;
  /** The failure comes late in the first grace, at about three quarters of it: a second grace would show. */
  const LATE_LOOK = Math.round(((3 / 4) * GRACE) / LOOK_EVERY);
  /** The most looks of a stop given one grace: its first, one for each pause of the grace and of the KILL, its last. */
  const MOST_LOOKS = (GRACE + FORCE_LANDS_WITHIN) / LOOK_EVERY + 2;
  /** Reads that list the guard alone, and fail from the look number `failFrom` on. */
  async function unlistable(script: string, failFrom: number) {
    let leader = 0;
    let looks = 0;
    const one = await startInSession(
      {
        pids: () => {
          looks += 1;
          if (looks >= failFrom) throw new NoAnswer("injected");
          return [leader];
        },
        startOf: system.startOf,
        memoryOf: system.memoryOf,
        ofThisBoot: () => true,
        placeOf: (pid) =>
          pid === leader ? { session: leader, group: leader, parent: 1 } : undefined,
      },
      ["/bin/sh", "-c", script],
      process.env,
      process.cwd(),
    );
    leader = one.container.id;
    started.push(one);
    one.release();
    return Object.assign(one, { looks: () => looks });
  }

  test("ends the group of its command and says so once", async () => {
    const out = file("unlistable-group");
    const script = readyScript({
      setUp: "sleep 60 &",
      say: `echo $$ >> ${out}; echo $! >> ${out}`,
      goesOn: "wait",
    });
    const one = await unlistable(script, 1);
    const pids = await until(pidsIn(out, 2));
    const said: string[] = [];
    await one.stop(300, (text) => said.push(text), NO_RECORD);
    await until(() => alive(pids).length === 0);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("cannot be listed");
  });

  test("ends the group of its command though its guard, the leader, has gone", async () => {
    const out = file("unlistable-leaderless");
    const one = await unlistable(`echo $$ >> ${out}; exec sleep 60`, 1);
    const [pid = 0] = await until(pidsIn(out));
    process.kill(one.container.id, "SIGKILL");
    await until(() => alive([one.container.id]).length === 0);
    await one.stop(300, () => {}, NO_RECORD);
    await until(() => alive([pid]).length === 0);
  });

  test("goes on with the same stop: TERM once, and the grace is not given twice", async () => {
    const out = file("unlistable-term");
    // The command counts the TERM it gets and goes on: only the KILL ends it.
    const script = readyScript({
      setUp: `trap 'echo term >> ${out}' TERM`,
      say: `echo ready >> ${out}`,
      goesOn: "while :; do sleep 0.05; done",
    });
    const one = await unlistable(script, LATE_LOOK);
    await until(() => writtenLines(out).includes("ready"));
    // The time of the stop is its looks, each a pause after the one before: a slow look takes none of the grace.
    const looked = one.looks();
    const time = spyOn(clock, "now").mockImplementation(() =>
      readingAt((one.looks() - looked) * LOOK_EVERY),
    );
    try {
      await one.stop(GRACE, () => {}, NO_RECORD);
    } finally {
      time.mockRestore();
    }
    // The failure comes in the first grace, and the KILL at its end. In a container whose first process reaps
    // nothing, the group then answers for ever: the stop waits for it as long as a KILL may take, never longer.
    expect(one.looks() - looked).toBeLessThanOrEqual(MOST_LOOKS);
    expect(writtenLines(out)).toEqual(["ready", "term"]);
  });
});
