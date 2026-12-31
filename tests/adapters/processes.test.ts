import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import {
  type Command,
  identityOf,
  memoryBelow,
  namedProcesses,
  niced,
  processes,
  runningTree,
  startTimes,
  stopHeld,
} from "../../src/adapters/processes.ts";
import { LOOK_EVERY } from "../../src/adapters/stop.ts";
import { system } from "../../src/adapters/system.ts";
import { supervise } from "../../src/app/supervise.ts";
import { memoryWatch, RUNAWAY_SHARE } from "../../src/domain/memory-watch.ts";
import { present } from "../../src/domain/present.ts";
import { heldBy, type ProcessIdentity } from "../../src/domain/processes.ts";
import { NO_RECORD, type StopState } from "../../src/domain/stop-record.ts";
import { SECOND } from "../../src/domain/units.ts";
import { lateStarter, stopOnceBorn } from "../late-starter.ts";
import { type ReadyScript, readyScript } from "../ready-script.ts";
import { alive, BURNS_TWICE, BURNT, stopTree, unguarded } from "../support.ts";
import { until } from "../until.ts";
import { writtenLines } from "../written.ts";

const started: Bun.Subprocess[] = [];
const start = (script: string, ...args: string[]) => {
  const child = Bun.spawn(["/bin/sh", "-c", script, ...args], { stdout: "ignore" });
  started.push(child);
  return child;
};
/** As `start`, for a script that traps: it returns once the script has said it is ready. */
const startReady = async (script: Omit<ReadyScript, "say">, ...args: string[]) => {
  const whole = readyScript({ ...script, say: "echo ready" });
  const child = Bun.spawn(["/bin/sh", "-c", whole, ...args], { stdout: "pipe" });
  started.push(child);
  await child.stdout.getReader().read();
  return child;
};
afterEach(() => {
  for (const child of started.splice(0)) child.kill("SIGKILL");
});

const identified = (child: Bun.Subprocess): ProcessIdentity =>
  present(identityOf(child.pid), `identity of process ${child.pid}`);
/** What a job holds below its command (see `heldBy`). */
const treeOf = (pid: number) =>
  heldBy(processes(), [pid], system.startOf).filter((below) => below !== pid);

/** What `ps` says of every process, its start in epoch seconds. */
async function ps() {
  const child = Bun.spawn(["/bin/ps", "-axo", "pid=,ppid=,uid=,stat=,lstart="], {
    env: { LC_ALL: "C", TZ: "UTC" },
  });
  const lines = (await new Response(child.stdout).text()).split("\n").filter(Boolean);
  return lines.map((line) => {
    const [pid, parent, user, state = "", ...time] = line.trim().split(/\s+/);
    const start = Date.parse(`${time.join(" ")} UTC`) / SECOND;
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

describe("memoryBelow", () => {
  const HOLD_200_MB =
    "globalThis.held = Buffer.alloc(200 * 1024 ** 2, 1); await Bun.sleep(60_000);";

  /** GB: a little under the 200 MB held, and far more than a shell takes. */
  const HELD = 0.19;
  /** GB: more than what is held and the runtime that holds it take together. */
  const HELD_AT_MOST = 0.5;

  test.each([
    ["the root itself", { setUp: "", goesOn: 'exec "$0" -e "$1"' }],
    ["a process below the root", { setUp: `trap 'kill $!' TERM; "$0" -e "$1" &`, goesOn: "wait" }],
  ])("holds what %s allocates", async (_, script) => {
    const root = await startReady(script, process.execPath, HOLD_200_MB);
    // One reading at a time: what a process holds moves from one to the next.
    const held = await until(() => {
      const { gb } = memoryBelow(processes(), [root.pid]);
      return gb > HELD && gb;
    });
    expect(held).toBeLessThan(HELD_AT_MOST);
    await stopTree(identified(root), 1000);
  });

  test("a process that is gone needs nothing", async () => {
    const gone = start("true");
    await gone.exited;
    expect(memoryBelow(processes(), [gone.pid])).toEqual({ gb: 0, complete: true });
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
    const root = await startReady({
      setUp: "trap '' TERM",
      goesOn: "while true; do sleep 0.1; done",
    });
    await stopTree(identified(root), 300);
    expect(await root.exited).toBe(137);
  });

  test("never stops another process that was given the same pid", async () => {
    const other = start("sleep 30");
    await stopTree({ pid: other.pid, born: "before" }, 300);
    expect(startTimes([other.pid]).size).toBe(1);
  });
});

/** Runs `read` with a system that says what a test wants of `pids`, `parentOf` or `startOf`, and puts it back. */
async function withSystem(
  change: Partial<Pick<typeof system, "pids" | "parentOf" | "startOf">>,
  read: () => Promise<unknown>,
) {
  const kept = { pids: system.pids, parentOf: system.parentOf, startOf: system.startOf };
  Object.assign(system, change);
  try {
    await read();
  } finally {
    Object.assign(system, kept);
  }
}
const howManyAlive = (pids: number[]) => alive(pids).length;

describe("the stop of a command at a terminal, once the processes cannot be listed", () => {
  test("still forces what was found before", async () => {
    // 100 and its child 101: 100 ends on TERM, 101 only on KILL, and only the first look can list.
    const table = new Map([
      [100, 1],
      [101, 100],
    ]);
    const given: Array<[number, string]> = [];
    let listed = false;
    await withSystem(
      {
        pids: () => {
          if (listed) throw new NoAnswer("injected");
          listed = true;
          return [...table.keys()];
        },
        parentOf: (pid) => table.get(pid),
        startOf: (pid) => (table.has(pid) ? "born" : undefined),
      },
      () =>
        stopHeld(
          () => (table.has(100) ? [100] : []),
          (pid, name) => {
            given.push([pid, name]);
            if (pid === 100 || name === "SIGKILL") table.delete(pid);
          },
          300,
          () => {},
          NO_RECORD,
        ),
    );
    expect(given).toContainEqual([101, "SIGKILL"]);
  });
});

test("a stop of a command at a terminal writes down what it asks and finds", async () => {
  const root = start("sleep 30 & wait");
  const [kid = 0] = await until(() => {
    const below = treeOf(root.pid);
    return below.length === 1 && below;
  });
  const written: StopState[] = [];
  await runningTree(root).stop(500, () => {}, { keep: (stop) => written.push(stop) > 0 });
  expect(written[0]?.found.map(({ pid }) => pid).sort()).toEqual([root.pid, kid].sort());
});
test("a stop of a command at a terminal writes down its KILL step", async () => {
  const root = await startReady({ setUp: "trap '' TERM; sleep 30 &", goesOn: "wait" });
  const written: StopState[] = [];
  await runningTree(root).stop(300, () => {}, { keep: (stop) => written.push(stop) > 0 });
  expect(written[0]?.killDue).toBeNull();
  expect(written.at(-1)?.killDue).not.toBeNull();
});
const folder = mkdtempSync(join(tmpdir(), "menisk-tree-"));
const pidIn = (file: string) => writtenLines(file).map(Number)[0];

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
      () => runningTree(root).stop(1000, () => {}, NO_RECORD),
    );
    await until(() => howManyAlive([root.pid]) === 0);
  });

  test("ends what the first TERM orphaned and that ignores it, by the KILL", async () => {
    const file = `${folder}/orphan`;
    const orphan = readyScript({
      setUp: "trap '' TERM",
      say: 'echo ready > "$0"',
      goesOn: "exec sleep 30",
    });
    const root = start(`(${orphan}) & wait`, file);
    await until(() => writtenLines(file).includes("ready"));
    const [kid = 0] = await until(() => {
      const below = treeOf(root.pid);
      return below.length === 1 && below;
    });
    await runningTree(root).stop(500, () => {}, NO_RECORD);
    await until(() => howManyAlive([root.pid, kid]) === 0);
  });

  test("ends what a member starts during the stop, its own parent long ended", async () => {
    const file = `${folder}/late`;
    const root = start(`${lateStarter(file)} & wait`);
    await until(() => pidIn(file));
    await stopOnceBorn(
      () => writtenLines(file).length === 2,
      (grace) => runningTree(root).stop(grace, () => {}, NO_RECORD),
    );
    const pids = writtenLines(file).map(Number);
    expect([pids.length, howManyAlive(pids)]).toEqual([2, 0]);
  });

  test("gives the KILL to a member whose start cannot be read, as to every member", async () => {
    const root = await startReady({ setUp: "trap '' TERM; sleep 30 &", goesOn: "wait" });
    const [kid = 0] = treeOf(root.pid);
    const startOf = system.startOf;
    await withSystem({ startOf: (pid) => (pid === kid ? undefined : startOf(pid)) }, () =>
      runningTree(root).stop(300, () => {}, NO_RECORD),
    );
    await until(() => howManyAlive([kid]) === 0);
  });

  test("is not stopped from reading its own start: the command still ends", async () => {
    const root = start("sleep 30 & wait");
    await until(() => treeOf(root.pid).length === 1);
    const startOf = system.startOf;
    await withSystem({ startOf: (pid) => (pid === process.pid ? undefined : startOf(pid)) }, () =>
      runningTree(root).stop(500, () => {}, NO_RECORD),
    );
    await until(() => howManyAlive([root.pid]) === 0);
  });

  test("leaves a daemon that left before the stop, as a container does", async () => {
    const root = start('(sleep 30 & echo $! > "$0") & wait; sleep 30', `${folder}/daemon`);
    const daemon = await until(() => pidIn(`${folder}/daemon`));
    await until(() => !treeOf(root.pid).includes(daemon));
    await runningTree(root).stop(500, () => {}, NO_RECORD);
    await until(() => howManyAlive([root.pid]) === 0);
    expect(howManyAlive([daemon])).toBe(1);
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
    await runningTree(root).stop(300, () => {}, NO_RECORD);
    expect(howManyAlive([kid])).toBe(1);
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
      resourceUsage: () => undefined,
      kill: () => {
        throw new Error("signalled");
      },
    };
    await runningTree(gone).stop(300, () => {}, NO_RECORD);
    expect(howManyAlive([stranger.pid, ...treeOf(stranger.pid)])).toBe(2);
  });
});

const NO_LIST = () => {
  throw new NoAnswer("injected");
};

describe("the stop of a command at a terminal, said and measured", () => {
  test("tells the processor time of its command and of what the command waited for, once it ended", async () => {
    const root = start(BURNS_TWICE);
    const running = runningTree(root);
    expect(running.processorTime()).toBeUndefined();
    await running.exited;
    expect(running.processorTime()).toBeGreaterThanOrEqual(2 * BURNT);
  });

  test("says once that only its command could be stopped when the processes cannot be listed", async () => {
    const root = start("sleep 30 & wait");
    await until(() => treeOf(root.pid).length === 1);
    const said: string[] = [];
    await withSystem({ pids: NO_LIST }, () =>
      runningTree(root).stop(300, (text) => said.push(text), NO_RECORD),
    );
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("cannot be listed");
    await until(() => howManyAlive([root.pid]) === 0);
  });

  test("says nothing when the processes can be listed", async () => {
    const root = start("sleep 30");
    const said: string[] = [];
    await runningTree(root).stop(300, (text) => said.push(text), NO_RECORD);
    expect(said).toEqual([]);
  });

  test("ends when the system cannot tell the start of a process, as a start that is unreadable", async () => {
    const root = start("sleep 30 & wait");
    await until(() => treeOf(root.pid).length === 1);
    await withSystem({ startOf: NO_LIST }, () => runningTree(root).stop(500, () => {}, NO_RECORD));
    await until(() => howManyAlive([root.pid]) === 0);
  });

  test("measures nothing of a stranger that has the pid of a command that ended", async () => {
    const stranger = start("sleep 30 & wait");
    await until(() => treeOf(stranger.pid).length === 1);
    const gone: Command = { ...ENDED, pid: stranger.pid };
    expect(runningTree(gone).measure()).toEqual({ gb: 0, complete: true });
  });

  test("lists nothing when it has no root: a stop of a process that ended is not a look at the machine", async () => {
    let listings = 0;
    await withSystem(
      {
        pids: () => {
          listings += 1;
          return [];
        },
        startOf: () => "another",
      },
      () => stopTree({ pid: 1, born: "before" }, 0),
    );
    expect(listings).toBe(0);
  });
});

/** A command that has ended and never signals. */
const ENDED: Command = {
  pid: 0,
  exitCode: 0,
  signalCode: null,
  exited: Promise.resolve(0),
  resourceUsage: () => undefined,
  kill: () => {
    throw new Error("signalled");
  },
};

describe("the stop of a command at a terminal, as a stop asked of the wrapper goes", () => {
  // The terminal gives its command the INT and the HUP itself, and the stop gives it one TERM: a `menisk run` gives
  // its command one TERM, so a job that holds another job gives its inner command one per run.
  test.each(["SIGTERM", "SIGINT", "SIGHUP"] as const)(
    "a stop asked by %s gives the command one TERM and nothing before it",
    async (asked) => {
      const given: Array<Parameters<Command["kill"]>[0]> = [];
      let ended = false;
      const command: Command = {
        pid: 100,
        get exitCode() {
          return ended ? 0 : null;
        },
        signalCode: null,
        exited: new Promise(() => {}),
        resourceUsage: () => undefined,
        kill: (signal) => {
          given.push(signal);
          ended = true;
        },
      };
      await withSystem(
        {
          pids: () => (ended ? [] : [100]),
          parentOf: () => 1,
          startOf: () => (ended ? undefined : "born"),
        },
        async () => {
          await supervise(runningTree(command), {
            watch: unguarded(),
            limit: 1,
            stopped: Promise.resolve(asked),
            record: NO_RECORD,
          });
        },
      );
      expect(given).toEqual(["SIGTERM"]);
    },
  );
});

describe("the stop ladder at a terminal, on a table of processes", () => {
  const BORN = (pid: number) => `b:${pid}`;
  /**
   * Processes 100, 101 and 102, each the child of the one before; returns each signal and who got it, and how many
   * times the stop looked at them.
   */
  async function onMachine(
    ends: ReadonlySet<NodeJS.Signals>,
    grace: number,
  ): Promise<{ given: Array<[number, string]>; looks: number }> {
    const table = new Map([
      [100, 1],
      [101, 100],
      [102, 101],
    ]);
    const given: Array<[number, string]> = [];
    let looks = 0;
    await withSystem(
      {
        pids: () => [...table.keys()],
        parentOf: (pid) => table.get(pid),
        startOf: (pid) => (table.has(pid) ? BORN(pid) : undefined),
      },
      () =>
        stopHeld(
          () => {
            looks += 1;
            return table.has(100) ? [100] : [];
          },
          (pid, name) => {
            given.push([pid, name]);
            if (ends.has(name)) table.delete(pid);
          },
          grace,
          () => {},
          NO_RECORD,
        ),
    );
    return { given, looks };
  }

  test("gives each signal to the children before their parent", async () => {
    expect((await onMachine(new Set(["SIGKILL"]), 0)).given).toEqual([
      [102, "SIGTERM"],
      [101, "SIGTERM"],
      [100, "SIGTERM"],
      [102, "SIGKILL"],
      [101, "SIGKILL"],
      [100, "SIGKILL"],
    ]);
  });

  test("does not wait for the grace once all of it ended, and forces nothing", async () => {
    // A stop that waits out this grace looks many times. The grace ends, so that such a stop ends too and puts the
    // system back.
    const { given, looks } = await onMachine(new Set(["SIGTERM"]), 10 * LOOK_EVERY);
    // The look of the TERM, and the one that finds nothing left.
    expect(looks).toBe(2);
    expect(given.filter(([, name]) => name === "SIGKILL")).toEqual([]);
  });
});

test("a child that a sample saw below the command and that left before the stop is spared", async () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-held-"));
  const daemonFile = join(folder, "daemon");
  // The subshell holds a child until a sample saw it, then ends: the child is below the command until then only. After
  // these turns, about 30 s, it ends by itself, so that a test that failed leaves nothing that runs for ever.
  const MOST_TURNS = 600;
  const untilSeen = `turn=0; until [ -e "$0.seen" ] || [ $((turn += 1)) -gt ${MOST_TURNS} ]; do sleep 0.05; done`;
  const holds = `(sleep 30 & echo $! > "$0"; ${untilSeen}) & sleep 30`;
  const root = start(holds, daemonFile);
  const daemon = await until(() => pidIn(daemonFile));
  const running = runningTree(root);
  let seen = false;
  const sampled = {
    ...running,
    measure: () => {
      seen ||= treeOf(root.pid).includes(daemon);
      return running.measure();
    },
  };
  const asked = Promise.withResolvers<NodeJS.Signals>();
  const supervised = supervise(sampled, {
    watch: unguarded(),
    limit: 1,
    stopped: asked.promise,
    record: NO_RECORD,
    grace: 300,
  });
  await until(() => seen);
  writeFileSync(`${daemonFile}.seen`, "");
  await until(() => !treeOf(root.pid).includes(daemon));
  asked.resolve("SIGINT");
  const result = await supervised;
  expect(result.end).toBe("stopped");
  expect(howManyAlive([root.pid])).toBe(0);
  // A sample saw it below the command; it left before the stop, so the stop does not touch it.
  expect(howManyAlive([daemon])).toBe(1);
  process.kill(daemon, "SIGKILL");
});

test("a real command above the share of a tiny memory, under a pressure that is faked, is stopped as a runaway, all of it", async () => {
  const TINY_CEILING = 1e-6;
  const folder = mkdtempSync(join(tmpdir(), "menisk-runaway-"));
  const daemonFile = join(folder, "daemon");
  const root = start(`(sleep 30 & echo $! > "$0"; wait) & sleep 30`, daemonFile);
  const daemon = await until(() => pidIn(daemonFile));
  const result = await supervise(runningTree(root), {
    limit: 1,
    stopped: new Promise(() => {}),
    record: NO_RECORD,
    grace: 300,
    watch: memoryWatch({
      ceiling: () => TINY_CEILING,
      pressure: () => "warning",
      sustained: 400,
    }),
  });
  expect(result.end).toBe("runaway");
  expect(result.peak).toBeGreaterThan(TINY_CEILING * RUNAWAY_SHARE);
  expect(howManyAlive([root.pid, daemon])).toBe(0);
});

describe("niced", () => {
  test("a command goes below the screen in priority", () => {
    expect(niced(["tsc", "-b"], "/bin/nice")).toEqual(["/bin/nice", "-n", "10", "tsc", "-b"]);
  });

  test("without nice in the path it still runs", () => {
    expect(niced(["tsc", "-b"], null)).toEqual(["tsc", "-b"]);
  });
});
