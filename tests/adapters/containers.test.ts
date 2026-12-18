import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  for (const one of started.splice(0)) await one.stop(200);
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
    await one.stop(1000);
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
    await one.stop(1000);
    expect(alive([pid])).toEqual([]);
  });

  test("lets go of a process that started a session of its own, and does not stop it", async () => {
    const out = file("leaver");
    const one = await run(
      `perl -MPOSIX -e 'POSIX::setsid(); open F, ">>${out}"; print F "$$\\n"; close F; sleep 60' & wait`,
    );
    const [pid = 0] = await until(pidsIn(out));
    bystanders.push(pid);
    expect(members(one)).not.toContain(pid);
    await one.stop(500);
    expect(alive([pid])).toEqual([pid]);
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
    await one.stop(1000);
    expect(alive([command])).toEqual([]);
  });

  test("stops its command when its wrapper is gone, with the time to end, then by force", async () => {
    // The wrapper is this test: its end of the channel closes when `detach` does, as when it dies.
    const out = file("eof");
    const one = await run(`trap '' TERM; echo $$ >> ${out}; while :; do sleep 1; done`);
    const [command = 0] = await until(pidsIn(out));
    const before = Date.now();
    one.detach();
    await until(() => alive([command]).length === 0);
    expect(Date.now() - before).toBeGreaterThanOrEqual(1500);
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

  test("a guard that is told another protocol does not start the command", async () => {
    const marker = file("never");
    const guard = Bun.spawn([MAIN, "__guard", "999", "--", "touch", marker]);
    expect(await guard.exited).toBe(2);
    expect(() => readFileSync(marker)).toThrow();
  });
});
