import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { realpathSync } from "node:fs";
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

describe("the stop of a command at a terminal", () => {
  test("ends all of it when the processes cannot be listed, from what it saw", async () => {
    const root = start("sleep 30 & sh -c 'sleep 30 & wait' & wait");
    const tree = await until(() => {
      const below = treeOf(root.pid);
      return below.length === 3 && below;
    });
    const command = runningTree(root);
    command.measure();
    const listed = system.pids;
    system.pids = () => {
      throw new NoAnswer("injected");
    };
    try {
      await command.stop(2000);
    } finally {
      system.pids = listed;
    }
    expect(startTimes([root.pid, ...tree]).size).toBe(0);
  });

  test("ends what lost its parent, when it was seen below the command before", async () => {
    // The root outlives the shell below it, as a runner does.
    const root = start("sh -c 'sleep 30 & wait' & wait; sleep 30");
    const [middle = 0, orphan = 0] = await until(() => {
      const below = treeOf(root.pid);
      return below.length === 2 && below;
    });
    const command = runningTree(root);
    command.measure();
    process.kill(middle, "SIGKILL");
    await until(() => !treeOf(root.pid).includes(orphan));
    await command.stop(2000);
    expect(startTimes([orphan]).size).toBe(0);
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
