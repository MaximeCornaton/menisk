import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { niced } from "../../src/adapters/posix/below-screen.ts";
import {
  type Command,
  identityOf,
  memoryOf,
  namedProcesses,
  runningTree,
  startTimes,
  stopHeld,
  stopTree,
} from "../../src/adapters/processes.ts";
import { system } from "../../src/adapters/system.ts";
import { supervise } from "../../src/app/supervise.ts";
import { memoryWatch, RUNAWAY_SHARE } from "../../src/domain/memory-watch.ts";
import { present } from "../../src/domain/present.ts";
import { type Found, heldBy, type ProcessIdentity } from "../../src/domain/processes.ts";
import type { Ending } from "../../src/domain/system.ts";
import { bun, SH, WAIT } from "../children.ts";
import { onMacOs, onWindows } from "../platform.ts";
import { portOf, portWith } from "../ports.ts";
import { until } from "../until.ts";
import { writtenLines } from "../written.ts";

// These suites run `sh` and `ps` children and read their trees: POSIX only. The program of a process
// and the parsing of what Windows tells are proved by their own tests and by the Windows CI job.
const posixDescribe = describe.skipIf(onWindows);
const posixTest = test.skipIf(onWindows);

const started: Bun.Subprocess[] = [];
const start = (script: string, ...args: string[]) => {
  const child = Bun.spawn([SH, "-c", script, ...args], { stdout: "ignore" });
  started.push(child);
  return child;
};
/** A program (see `bun` of the children), started like a script of `start`. */
const startProgram = (program: string[]) => {
  const child = Bun.spawn(program, { stdout: "ignore" });
  started.push(child);
  return child;
};
afterEach(() => {
  for (const child of started.splice(0)) child.kill("SIGKILL");
});

const identified = (child: Bun.Subprocess): ProcessIdentity =>
  present(identityOf(child.pid), `identity of process ${child.pid}`);
/** What a job holds below its command (see `heldBy`). */
const treeOf = (pid: number) => {
  const look = system.look();
  return heldBy(look.processes(), [pid], look.startOf).filter((below) => below !== pid);
};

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

posixDescribe("what the system tells is what ps tells", () => {
  test("the processes, their parents and their start", async () => {
    const list = () =>
      new Map(
        system
          .look()
          .processes()
          .map(({ pid, parent }) => [pid, parent]),
      );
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
    if (!onMacOs) return;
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
});

test("the program of a process", () => {
  const self = namedProcesses().find(({ pid }) => pid === process.pid);
  expect(self?.parent).toBe(process.ppid);
  if (onWindows) {
    // Windows tells the program with `/` and no extension.
    expect(basename(self?.path ?? "").toLowerCase()).toMatch(/^bun(\.exe)?$/);
  } else {
    expect(self?.path).toBe(realpathSync(process.execPath));
  }
});

posixDescribe("memoryOf", () => {
  const HOLD_200_MB =
    "globalThis.held = Buffer.alloc(200 * 1024 ** 2, 1); await Bun.sleep(60_000);";

  /** GB: a little under the 200 MB held, and far more than a shell takes. */
  const HELD = 0.19;
  /** GB: more than what is held and the runtime that holds it take together. */
  const HELD_AT_MOST = 0.5;

  test.each([
    ["the root itself", 'exec "$0" -e "$1"'],
    ["a process below the root", `trap 'kill $!' TERM; "$0" -e "$1" & wait`],
  ])("holds what %s allocates", async (_, script) => {
    const root = start(script, process.execPath, HOLD_200_MB);
    // One reading at a time: what a process holds moves from one to the next.
    const held = await until(() => {
      const memory = memoryOf(system.look(), [root.pid]);
      return memory > HELD && memory;
    });
    expect(held).toBeLessThan(HELD_AT_MOST);
    await stopTree(identified(root), 1000);
  });

  test("a process that is gone needs nothing", async () => {
    const gone = start("true");
    await gone.exited;
    expect(memoryOf(system.look(), [gone.pid])).toBe(0);
  });
});

describe("stopTree", () => {
  /** A program of bun that starts one that starts one that waits: three levels, on every system. */
  const LEVELS = bun(
    `Bun.spawn(${JSON.stringify(bun(`Bun.spawn(${JSON.stringify(bun(WAIT))}); ${WAIT}`))}); ${WAIT}`,
  );

  test("stops every level", async () => {
    const root = startProgram(LEVELS);
    const tree = await until(() => {
      const below = treeOf(root.pid);
      return below.length === 2 && below;
    });
    await stopTree(identified(root), 10_000);
    expect(startTimes([root.pid, ...tree]).size).toBe(0);
  });

  test("never stops another process that was given the same pid", async () => {
    const other = startProgram(bun(WAIT));
    await until(() => startTimes([other.pid]).size === 1);
    await stopTree({ pid: other.pid, born: "before" }, 300);
    expect(startTimes([other.pid]).size).toBe(1);
  });
});

posixDescribe("stopTree, by signals", () => {
  test("forces what does not stop when asked", async () => {
    const root = start("trap '' TERM; while true; do sleep 0.1; done");
    await until(() => treeOf(root.pid).length > 0);
    await stopTree(identified(root), 300);
    expect(await root.exited).toBe(137);
  });
});

const NO_LIST = () => {
  throw new NoAnswer("injected");
};
const alive = (pids: number[]) => startTimes(pids).size;
const folder = mkdtempSync(join(tmpdir(), "menisk-tree-"));
const pidIn = (file: string) => writtenLines(file).map(Number)[0];

posixDescribe("the stop of a command at a terminal", () => {
  test("ends the command when the processes cannot be listed", async () => {
    const root = start("sleep 30 & wait");
    await until(() => treeOf(root.pid).length === 1);
    await runningTree(root, portWith({ processes: NO_LIST })).stop(1000, () => {});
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
    const real = system.look();
    const unreadable = portWith({
      startOf: (pid) => (pid === kid ? undefined : real.startOf(pid)),
    });
    await runningTree(root, unreadable).stop(300, () => {});
    await until(() => alive([kid]) === 0);
  });

  test("is not stopped from reading its own start: the command still ends", async () => {
    const root = start("sleep 30 & wait");
    await until(() => treeOf(root.pid).length === 1);
    const real = system.look();
    const blind = portWith({
      startOf: (pid) => (pid === process.pid ? undefined : real.startOf(pid)),
    });
    await runningTree(root, blind).stop(500, () => {});
    await until(() => alive([root.pid]) === 0);
  });

  test("leaves a daemon that left before the stop, as a container does", async () => {
    const root = start('(sleep 30 & echo $! > "$0") & wait; sleep 30', `${folder}/daemon`);
    const daemon = await until(() => pidIn(`${folder}/daemon`));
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
      unref: () => {},
    };
    await runningTree(gone).stop(300, () => {});
    expect(alive([stranger.pid, ...treeOf(stranger.pid)])).toBe(2);
  });
});

posixDescribe("the stop of a command at a terminal, said and measured", () => {
  test("says once that only its command could be stopped when the processes cannot be listed", async () => {
    const root = start("sleep 30 & wait");
    await until(() => treeOf(root.pid).length === 1);
    const said: string[] = [];
    await runningTree(root, portWith({ processes: NO_LIST })).stop(300, (text) => said.push(text));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("cannot be listed");
    await until(() => alive([root.pid]) === 0);
  });

  test("says nothing when the processes can be listed", async () => {
    const root = start("sleep 30");
    const said: string[] = [];
    await runningTree(root).stop(300, (text) => said.push(text));
    expect(said).toEqual([]);
  });

  test("ends when the system cannot tell the start of a process, as a start that is unreadable", async () => {
    const root = start("sleep 30 & wait");
    await until(() => treeOf(root.pid).length === 1);
    await runningTree(root, portWith({ startOf: NO_LIST })).stop(500, () => {});
    await until(() => alive([root.pid]) === 0);
  });

  test("measures nothing of a stranger that has the pid of a command that ended", async () => {
    const stranger = start("sleep 30 & wait");
    await until(() => treeOf(stranger.pid).length === 1);
    const gone: Command = { ...ENDED, pid: stranger.pid };
    expect(runningTree(gone).measure()).toBe(0);
  });

  test("lists nothing when it has no root: a stop of a process that ended is not a look at the machine", async () => {
    let listings = 0;
    const counting = portWith({
      processes: () => {
        listings += 1;
        return [];
      },
      startOf: () => "another",
    });
    await stopTree({ pid: 1, born: "before" }, 0, counting);
    expect(listings).toBe(0);
  });
});

/** A command that has ended and never signals. */
const ENDED: Command = {
  pid: 0,
  exitCode: 0,
  signalCode: null,
  exited: Promise.resolve(0),
  kill: () => {
    throw new Error("signalled");
  },
  unref: () => {},
};

describe("the stop of a command at a terminal, as a stop asked of the wrapper goes", () => {
  // A command that never ends must not keep the wrapper alive once the wrapper stops waiting: the one place that
  // lets go of it is `detach`, and `launch` does not (on Windows an unreferenced command is never seen to end).
  test("the wrapper lets go of the command when it stops waiting for it, and not before", () => {
    let letGo = 0;
    const running = runningTree({ ...ENDED, unref: () => letGo++ });
    expect(letGo).toBe(0);
    running.detach();
    expect(letGo).toBe(1);
  });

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
        kill: (signal) => {
          given.push(signal);
          ended = true;
        },
        unref: () => {},
      };
      const port = portWith({
        processes: () => (ended ? [] : [{ pid: 100, parent: 1 }]),
        startOf: () => (ended ? undefined : "born"),
      });
      await supervise(runningTree(command, port), {
        limit: 1,
        stopped: Promise.resolve(asked),
        patience: { grace: 10_000, lastWait: 10 },
      });
      expect(given).toEqual(["SIGTERM"]);
    },
  );
});

describe("the stop ladder at a terminal, on a table of processes", () => {
  const BORN = (pid: number) => `b:${pid}`;
  /** Processes 100, 101 and 102, each the child of the one before; returns each end, who got it, and the looks made. */
  async function onMachine(ends: ReadonlySet<Ending>, grace: number) {
    const table = new Map([
      [100, 1],
      [101, 100],
      [102, 101],
    ]);
    const given: Array<[Found, Ending]> = [];
    const port = portOf(table, BORN, (found, how) => {
      given.push([found, how]);
      if (ends.has(how)) table.delete(found.pid);
    });
    let looks = 0;
    const counted = {
      look: () => {
        looks += 1;
        return port.look();
      },
      end: port.end,
    };
    await stopHeld(
      () => (table.has(100) ? [100] : []),
      grace,
      () => {},
      counted,
    );
    return { given, looks };
  }
  const pidsAndHow = (given: Array<[Found, Ending]>) => given.map(([{ pid }, how]) => [pid, how]);

  test("gives each end to the children before their parent", async () => {
    expect(pidsAndHow((await onMachine(new Set(), 0)).given)).toEqual([
      [102, "ask"],
      [101, "ask"],
      [100, "ask"],
      [102, "force"],
      [101, "force"],
      [100, "force"],
    ]);
  });

  // Each step reads the machine where it is: the look that asks, the look that finds nothing left, and the look
  // before the force. A look reused from the first step would find all of it still there, and wait for the grace.
  test("looks again after the ask, finds nothing, and forces nothing: three looks, no wait", async () => {
    const { given, looks } = await onMachine(new Set<Ending>(["ask"]), 10_000);
    expect(looks).toBe(3);
    expect(pidsAndHow(given).filter(([, how]) => how === "force")).toEqual([]);
  });

  // What an end checks is the start its own look read: never one read later, which would name another process.
  test("gives every end the start that its look read", async () => {
    const { given } = await onMachine(new Set(), 0);
    expect(given.map(([found]) => found)).toEqual(
      given.map(([{ pid }]) => ({ pid, born: BORN(pid) })),
    );
  });
});

posixTest(
  "a child that a sample saw below the command and that left before the stop is spared",
  async () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-held-"));
    const daemonFile = join(folder, "daemon");
    // The subshell holds a child for a while, then ends: the child is below the command at the first sample only.
    const root = start(`(sleep 30 & echo $! > "$0"; sleep 0.6) & sleep 30`, daemonFile);
    const daemon = await until(() => pidIn(daemonFile));
    const stopAt = Bun.sleep(1_200).then(() => "SIGINT" as const);
    const result = await supervise(runningTree(root), {
      limit: 1,
      stopped: stopAt,
      patience: { grace: 300, lastWait: 5_000 },
    });
    expect(result.end).toBe("stopped");
    expect(alive([root.pid])).toBe(0);
    // A sample saw it below the command; it left before the stop, so the stop does not touch it.
    expect(alive([daemon])).toBe(1);
    process.kill(daemon, "SIGKILL");
  },
);

posixTest(
  "a real command above the share of a tiny memory, under a pressure that is faked, is stopped as a runaway, all of it",
  async () => {
    const TINY_CEILING = 1e-6;
    const folder = mkdtempSync(join(tmpdir(), "menisk-runaway-"));
    const daemonFile = join(folder, "daemon");
    const root = start(`(sleep 30 & echo $! > "$0"; wait) & sleep 30`, daemonFile);
    const daemon = await until(() => pidIn(daemonFile));
    const result = await supervise(runningTree(root), {
      limit: 1,
      stopped: new Promise(() => {}),
      patience: { grace: 300, lastWait: 5_000 },
      watch: memoryWatch({
        ceiling: () => TINY_CEILING,
        pressure: () => "warning",
        sustained: 400,
      }),
    });
    expect(result.end).toBe("runaway");
    expect(result.peak).toBeGreaterThan(TINY_CEILING * RUNAWAY_SHARE);
    expect(alive([root.pid, daemon])).toBe(0);
  },
);

describe("niced", () => {
  test("a command goes below the screen in priority", () => {
    expect(niced(["tsc", "-b"], "/bin/nice")).toEqual(["/bin/nice", "-n", "10", "tsc", "-b"]);
  });

  test("without nice in the path it still runs", () => {
    expect(niced(["tsc", "-b"], null)).toEqual(["tsc", "-b"]);
  });
});
