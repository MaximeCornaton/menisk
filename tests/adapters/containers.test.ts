import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { startInSession } from "../../src/adapters/posix/start.ts";
import { startTimes } from "../../src/adapters/processes.ts";
import { system } from "../../src/adapters/system.ts";
import { type Contained, NoContainer } from "../../src/domain/container.ts";
import { MAIN } from "../cli/machine.ts";
import { until } from "../until.ts";

// What a container does with real processes, on the system these tests run on.
const { containers } = system;
const program = process.argv[1];
// The guard is this program started again: here that is the sources.
beforeEach(() => {
  process.argv[1] = MAIN;
});
afterAll(() => {
  process.argv[1] = program as string;
});

const folder = mkdtempSync(join(tmpdir(), "menisk-container-"));
afterAll(() => rmSync(folder, { recursive: true }));

const started: Contained[] = [];
const bystanders: number[] = [];
afterEach(async () => {
  for (const one of started.splice(0)) await one.stop(200, () => {});
  for (const pid of bystanders.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
});

async function run(script: string): Promise<Contained> {
  const one = await containers.start(["/bin/sh", "-c", script], process.env);
  started.push(one);
  one.release();
  return one;
}
const alive = (pids: number[]) => pids.filter((pid) => startTimes(pids).has(pid));
/** The pids a command wrote in a file, once there are `count` of them. */
const pidsIn =
  (file: string, count = 1) =>
  () => {
    try {
      const found = readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(Number);
      return found.length >= count && found;
    } catch {
      return false;
    }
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

  test("is stopped with all its members, once, and nothing else", async () => {
    const out = file("stop");
    const one = await run(`echo $$ >> ${out}; sleep 60 & echo $! >> ${out}; wait`);
    const pids = await until(pidsIn(out, 2));
    const bystander = Bun.spawn(["sleep", "60"]);
    bystanders.push(bystander.pid);
    await one.stop(1000, () => {});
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
    await one.stop(1000, () => {});
    expect(alive([pid])).toEqual([]);
  });

  test("keeps a child that started a session of its own while its parent is a member, counts it and stops it", async () => {
    const out = file("setsid-child");
    const one = await run(
      `perl -MPOSIX -e 'POSIX::setsid(); $x = "a" x 300_000_000; open F, ">>${out}"; print F "$$\\n"; close F; sleep 60' & wait`,
    );
    const [pid = 0] = await until(pidsIn(out));
    expect(members(one)).toContain(pid);
    // The child holds 300 MB and is counted: a browser started by a test runner is what the job needs.
    expect(containers.memory(one.container, one.command)).toBeGreaterThan(0.25);
    await one.stop(1000, () => {});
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
    expect(containers.memory(one.container, one.command)).toBeLessThan(0.25);
    await one.stop(500, () => {});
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
    await one.stop(500, () => {});
    await until(() => alive([pid]).length === 0);
  });

  test("tells the wrapper, and writes nothing itself, when the command cannot be started", async () => {
    const one = await containers.start(["/nonexistent/program"], process.env);
    started.push(one);
    one.release();
    expect(await one.exited).toBe(127);
    expect(one.said?.()).toMatch(/\S/);
  });

  test("is not recognised from the number of a session that has ended", async () => {
    const bystander = Bun.spawn(["sleep", "60"]);
    bystanders.push(bystander.pid);
    const stale = { kind: "session" as const, id: bystander.pid, born: "another time" };
    expect(containers.members(stale, { pid: 1, born: "x" })).toEqual([]);
  });

  test("tells its status once its guard reports it, and says nothing for a guard killed alone", async () => {
    const done = await run("exit 7");
    expect(await done.exited).toBe(7);

    const out = file("watched");
    const one = await run(`echo $$ >> ${out}; exec sleep 60`);
    const [command = 0] = await until(pidsIn(out));
    process.kill(one.container.id, "SIGKILL");
    // Nothing reported it: this is not an end. The command is still there to be stopped by the one who watches.
    expect(await one.exited).toBeUndefined();
    expect(alive([command])).toEqual([command]);
    await one.stop(1000, () => {});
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
    await expect(containers.start(["true"], process.env)).rejects.toBeInstanceOf(NoContainer);
  });

  test("is said when the guard speaks another protocol", async () => {
    // The guard of an older or newer menisk answers with its exit status and nothing on the channel.
    program("other-guard.js", "process.exit(2);");
    await expect(containers.start(["true"], process.env)).rejects.toBeInstanceOf(NoContainer);
  });

  test("leaves the streams of the job clean when the program is an older menisk that prints its help", async () => {
    // What an older binary does with a command it does not know: its help on the output, and a status.
    const old = file("old-menisk.js");
    writeFileSync(
      old,
      'for (let line = 0; line < 32; line++) console.log("menisk help line " + line); console.error("usage"); process.exit(1);',
    );
    const child = Bun.spawn(["bun", join(import.meta.dir, "..", "cli", "start-only.ts"), "true"], {
      env: { ...process.env, GUARD_PROGRAM: old },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [output, errors] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect({ output, errors }).toEqual({ output: "none NoContainer\n", errors: "" });
  });

  test("leaves no guard behind and starts nothing when its wrapper dies between ready and go", async () => {
    const marker = file("started");
    const child = Bun.spawn(
      ["bun", join(import.meta.dir, "..", "cli", "start-only.ts"), `touch ${marker}`],
      {
        stdout: "pipe",
      },
    );
    const reader = child.stdout.getReader();
    const said = new TextDecoder().decode((await reader.read()).value);
    const guard = Number(said.split(" ")[1]);
    expect(said).toStartWith("ready ");
    child.kill("SIGKILL");
    await child.exited;
    await until(() => alive([guard]).length === 0);
    expect(() => readFileSync(marker)).toThrow();
  });

  test("a guard that is told another protocol does not start the command", async () => {
    const marker = file("never");
    const guard = Bun.spawn([MAIN, "__guard", "999", "--", "touch", marker]);
    expect(await guard.exited).toBe(2);
    expect(() => readFileSync(marker)).toThrow();
  });
});

describe("a container asked by a forwarded signal", () => {
  test("is asked once: the command gets no TERM on top of it, and is forced after the grace", async () => {
    const out = file("one-ask");
    const one = await run(
      `trap 'echo int >> ${out}' INT; trap 'echo term >> ${out}' TERM; echo $$ >> ${out}; while :; do sleep 0.1; done`,
    );
    const [pid = 0] = await until(pidsIn(out));
    one.forward("SIGINT");
    await until(() => readFileSync(out, "utf8").includes("int"));
    const before = Date.now();
    await one.stop(600, () => {});
    expect(Date.now() - before).toBeGreaterThanOrEqual(500);
    await until(() => alive([pid]).length === 0);
    expect(readFileSync(out, "utf8").trim().split("\n").slice(1)).toEqual(["int"]);
  });

  test("still asks with TERM what the command started in another group", async () => {
    const out = file("other-group");
    const one = await run(
      `perl -MPOSIX -e 'POSIX::setsid(); $SIG{TERM}=sub { open F, ">>${out}"; print F "term\\n"; close F; exit 0 }; open F, ">>${out}"; print F "$$\\n"; close F; sleep 60' & wait`,
    );
    const [pid = 0] = await until(pidsIn(out));
    bystanders.push(pid);
    one.forward("SIGINT");
    await one.stop(1000, () => {});
    await until(() => alive([pid]).length === 0);
    expect(readFileSync(out, "utf8")).toContain("term");
  });
});

describe("a container whose processes cannot be listed", () => {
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
        placeOf: (pid) =>
          pid === leader ? { session: leader, group: leader, parent: 1 } : undefined,
      },
      ["/bin/sh", "-c", script],
      process.env,
    );
    leader = one.container.id;
    started.push(one);
    one.release();
    return one;
  }

  test("ends the group of its command and says so once", async () => {
    const out = file("unlistable-group");
    const one = await unlistable(`echo $$ >> ${out}; sleep 60 & wait`, 1);
    const [pid = 0] = await until(pidsIn(out));
    const said: string[] = [];
    await one.stop(300, (text) => said.push(text));
    await until(() => alive([pid]).length === 0);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("cannot be listed");
  });

  test("does not ask again with TERM when the first look had asked", async () => {
    const out = file("unlistable-term");
    // The command counts the TERM it gets and goes on: only the KILL ends it.
    const one = await unlistable(
      `trap 'echo term >> ${out}' TERM; echo ready >> ${out}; while :; do sleep 0.05; done`,
      4,
    );
    await until(() => {
      try {
        return readFileSync(out, "utf8").includes("ready");
      } catch {
        return false;
      }
    });
    await one.stop(600, () => {});
    expect(readFileSync(out, "utf8").trim().split("\n")).toEqual(["ready", "term"]);
  });
});
