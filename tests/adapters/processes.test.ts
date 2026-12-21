import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import {
  identityOf,
  memoryOf,
  namedProcesses,
  niced,
  processes,
  runningTree,
  startTimes,
  stopTree,
} from "../../src/adapters/processes.ts";
import { system } from "../../src/adapters/system.ts";
import { descendantsOf, type ProcessIdentity } from "../../src/domain/processes.ts";
import { until } from "../until.ts";

setDefaultTimeout(30_000);

const started: Bun.Subprocess[] = [];
const start = (script: string, ...args: string[]) => {
  const child = Bun.spawn(["/bin/sh", "-c", script, ...args], { stdout: "ignore" });
  started.push(child);
  return child;
};
afterEach(() => {
  for (const child of started.splice(0)) child.kill("SIGKILL");
});

const identified = (child: Bun.Subprocess) => identityOf(child.pid) as ProcessIdentity;
const treeOf = (pid: number) => descendantsOf(processes(), pid).map((one) => one.pid);

/** What `ps` says of every process, its start in epoch seconds. */
async function ps() {
  const child = Bun.spawn(["/bin/ps", "-axo", "pid=,ppid=,uid=,stat=,lstart="], {
    env: { LC_ALL: "C", TZ: "UTC" },
  });
  const lines = (await new Response(child.stdout).text()).split("\n").filter(Boolean);
  return lines.map((line) => {
    const [pid, parent, user, state = "", ...time] = line.trim().split(/\s+/);
    const start = Date.parse(`${time.join(" ")} UTC`) / 1000;
    return { pid: Number(pid), parent: Number(parent), user: Number(user), state, start };
  });
}

describe("what the system tells is what ps tells", () => {
  test("the processes, their parents and their start", async () => {
    const list = () => new Map(processes().map(({ pid, parent }) => [pid, parent]));
    const before = list();
    const told = await ps();
    const born = startTimes(told.map(({ pid }) => pid));
    const after = list();
    // A process that came, left or changed parent in between says nothing. Pid 0 is the kernel,
    // which ps leaves out.
    const lasting = [...after.keys()].filter((pid) => pid && before.get(pid) === after.get(pid));
    expect(lasting.length).toBeGreaterThan(3);

    const byPid = new Map(told.map((one) => [one.pid, one]));
    expect(lasting.map((pid) => ({ pid, parent: after.get(pid) }))).toEqual(
      lasting.map((pid) => ({ pid, parent: byPid.get(pid)?.parent })),
    );
    // Linux counts a start in ticks of its boot, which ps turns into a date: only macOS gives one.
    if (process.platform !== "darwin") return;
    const mine = lasting.filter((pid) => byPid.get(pid)?.user === process.getuid?.());
    expect(mine.map((pid) => ({ pid, start: Math.floor(Number(born.get(pid)) / 1e6) }))).toEqual(
      mine.map((pid) => ({ pid, start: byPid.get(pid)?.start ?? 0 })),
    );
  });

  test("a process that has ended has no entry, even before its parent knows", async () => {
    // The shell becomes a sleep that never reads the exit code of the short one.
    const parent = start("sleep 0.5 & exec sleep 30");
    const [zombie = 0] = await until(() => {
      const children = treeOf(parent.pid);
      return children.length > 0 && children;
    });
    expect(startTimes([zombie]).has(zombie)).toBe(true);
    await until(() => !startTimes([zombie]).has(zombie));
    expect((await ps()).find(({ pid }) => pid === zombie)?.state).toStartWith("Z");
    expect(treeOf(parent.pid)).toEqual([]);
  });

  test("the program of a process", () => {
    const self = namedProcesses().find(({ pid }) => pid === process.pid);
    expect(self).toEqual({
      pid: process.pid,
      parent: process.ppid,
      path: realpathSync(process.execPath),
    });
  });
});

describe("memoryOf", () => {
  const HOLD_200_MB =
    "globalThis.held = Buffer.alloc(200 * 1024 ** 2, 1); await Bun.sleep(60_000);";

  test("holds what the whole tree allocates, its root included", async () => {
    // The shell stays above bun, so the memory is one level below the root.
    const script = `trap 'kill $!' TERM; "$0" -e "$1" & wait`;
    const root = start(script, process.execPath, HOLD_200_MB);
    const held = await until(() => {
      const memory = memoryOf(processes(), root.pid);
      return memory > 0.19 && memory;
    });
    expect(held).toBeLessThan(0.5);
    const [bun = 0] = treeOf(root.pid);
    expect(memoryOf(processes(), bun)).toBeGreaterThan(0.19);
    await stopTree(identified(root), 1000);
  });

  test("a process that is gone needs nothing", async () => {
    const gone = start("true");
    await gone.exited;
    expect(memoryOf(processes(), gone.pid)).toBe(0);
  });
});

describe("stopTree", () => {
  test("stops every level", async () => {
    const root = start("sleep 30 & sh -c 'sleep 30 & wait' & wait");
    const tree = await until(() => {
      const below = treeOf(root.pid);
      return below.length === 3 && below;
    });
    await stopTree(identified(root), 10_000);
    expect(startTimes([root.pid, ...tree]).size).toBe(0);
  });

  test("forces what does not stop when asked", async () => {
    const root = start("trap '' TERM; while true; do sleep 0.1; done");
    await until(() => treeOf(root.pid).length > 0);
    await stopTree(identified(root), 300);
    expect(await root.exited).toBe(137);
  });

  test("never stops another process that was given the same pid", async () => {
    const other = start("sleep 30");
    await stopTree({ pid: other.pid, born: "before" }, 300);
    expect(startTimes([other.pid]).size).toBe(1);
  });
});

/** Runs `read` with a system that says what a test wants of `pids` or `startOf`, and puts it back. */
async function withSystem(
  change: { pids?: () => readonly number[]; startOf?: (pid: number) => string | undefined },
  read: () => Promise<void>,
) {
  const kept = { pids: system.pids, startOf: system.startOf };
  Object.assign(system, change);
  try {
    await read();
  } finally {
    Object.assign(system, kept);
  }
}
const alive = (pids: number[]) => startTimes(pids).size;
const folder = mkdtempSync(join(tmpdir(), "menisk-tree-"));
const readIfThere = (file: string) => {
  try {
    return readFileSync(file, "utf8").trim() || false;
  } catch {
    return false;
  }
};

describe("the stop of a command at a terminal", () => {
  test("ends the command when the processes cannot be listed", async () => {
    const root = start("sleep 30 & wait");
    await until(() => treeOf(root.pid).length === 1);
    await withSystem(
      {
        pids: () => {
          throw new NoAnswer("injected");
        },
      },
      () => runningTree(root).stop(1000, () => {}),
    );
    await until(() => alive([root.pid]) === 0);
  });

  test("ends what the first TERM orphaned and that ignores it, by the KILL", async () => {
    const root = start("(trap '' TERM; exec sleep 30) & wait");
    const [kid = 0] = await until(() => {
      const below = treeOf(root.pid);
      return below.length === 1 && below;
    });
    await runningTree(root).stop(500, () => {});
    await until(() => alive([root.pid, kid]) === 0);
  });

  test("gives the KILL to a member whose start cannot be read, as to every member", async () => {
    const root = start("trap '' TERM; sleep 30 & wait");
    const [kid = 0] = await until(() => {
      const below = treeOf(root.pid);
      return below.length === 1 && below;
    });
    const startOf = system.startOf;
    await withSystem({ startOf: (pid) => (pid === kid ? undefined : startOf(pid)) }, () =>
      runningTree(root).stop(300, () => {}),
    );
    await until(() => alive([kid]) === 0);
  });

  test("is not stopped from reading its own start: the command still ends", async () => {
    const root = start("sleep 30 & wait");
    await until(() => treeOf(root.pid).length === 1);
    const startOf = system.startOf;
    await withSystem({ startOf: (pid) => (pid === process.pid ? undefined : startOf(pid)) }, () =>
      runningTree(root).stop(500, () => {}),
    );
    await until(() => alive([root.pid]) === 0);
  });

  test("leaves a daemon that left before the stop, as a container does", async () => {
    const root = start('(sleep 30 & echo $! > "$0") & wait; sleep 30', `${folder}/daemon`);
    const daemon = Number(await until(() => readIfThere(`${folder}/daemon`)));
    await until(() => !treeOf(root.pid).includes(daemon));
    await runningTree(root).stop(500, () => {});
    await until(() => alive([root.pid]) === 0);
    expect(alive([daemon])).toBe(1);
    process.kill(daemon, "SIGKILL");
  });

  test("a child left after the root ended has left: nothing is held without a root", async () => {
    const root = start("sleep 30 & wait");
    const [kid = 0] = await until(() => {
      const below = treeOf(root.pid);
      return below.length === 1 && below;
    });
    process.kill(root.pid, "SIGKILL");
    await root.exited;
    await runningTree(root).stop(300, () => {});
    expect(alive([kid])).toBe(1);
    process.kill(kid, "SIGKILL");
  });

  test("never signals a stranger that has the pid of a command that ended", async () => {
    const stranger = start("sleep 30 & wait");
    await until(() => treeOf(stranger.pid).length === 1);
    const gone = {
      pid: stranger.pid,
      exitCode: 0,
      signalCode: null,
      exited: Promise.resolve(0),
      kill: () => {
        throw new Error("signalled");
      },
    };
    await runningTree(gone).stop(300, () => {});
    expect(alive([stranger.pid, ...treeOf(stranger.pid)])).toBe(2);
  });
});

describe("niced", () => {
  test("a command goes below the screen in priority", () => {
    expect(niced(["tsc", "-b"], "/bin/nice")).toEqual(["/bin/nice", "-n", "10", "tsc", "-b"]);
  });

  test("without nice in the path it still runs", () => {
    expect(niced(["tsc", "-b"], null)).toEqual(["tsc", "-b"]);
  });
});
