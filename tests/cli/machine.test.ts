import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  openSync,
  readSync,
  realpathSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { identityOf, membersOf, startTimes } from "../../src/adapters/processes.ts";
import { system } from "../../src/adapters/system.ts";
import { Roster } from "../../src/domain/processes.ts";
import { MINUTE, SECOND } from "../../src/domain/units.ts";
import { readyScript } from "../ready-script.ts";
import { until } from "../until.ts";
import {
  forceSessions,
  forcesOf,
  HAS_TERMINAL_TOOL,
  HELD_LIMIT_MINUTES,
  leftAfter,
  leftInHome,
  sessionOf,
  sh,
  TERMINAL_TOOL,
  TestMachine,
} from "./machine.ts";

/** The message of a removal refused because the folder is in use. */
const BUSY_MESSAGE = "EBUSY: resource busy or locked";

/** What a stop rejected with, or `undefined` when it ended well: a rejection turned into a value to assert on. */
const failureOf = (stop: Promise<void>): Promise<unknown> =>
  stop.then(
    () => undefined,
    (error: unknown) => error,
  );

/** More than a pipe holds, on every system of the tests. */
const PIPE_BYTES = 1 << 20;

/** A pipe with a name that takes no more: a program that writes to it is held there until it is read. */
function fullPipe(path: string): number {
  if (!Bun.spawnSync(["mkfifo", path]).success) throw new Error("no pipe could be made");
  const pipe = openSync(path, constants.O_RDWR | constants.O_NONBLOCK);
  // Byte by byte: a pipe that refuses a larger piece may still take a smaller one.
  const byte = new Uint8Array(1);
  expect(() => {
    while (true) writeSync(pipe, byte);
  }).toThrow("EAGAIN");
  return pipe;
}

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine([]);
});
afterEach(() => machine.stop());

describe("the test machine", () => {
  test("a held limit does not pass until the test says, however long the job runs", async () => {
    // Twice the limit: a program whose clock ran would stop the job, and end it by 124.
    const seconds = (2 * HELD_LIMIT_MINUTES * MINUTE) / SECOND;
    const script = `sleep ${seconds}; exit 7`;
    const { wrapper } = machine.underHeldLimit(...sh(script));
    expect((await machine.result(wrapper)).code).toBe(7);
  });

  test("a queue whose file is not there, or lies before its schema, has no row", () => {
    const rows = () => machine.rows("select id from job");
    expect(rows()).toEqual([]);
    writeFileSync(join(machine.home, ".menisk", "queue.db"), "");
    expect(rows()).toEqual([]);
  });

  test.skipIf(!HAS_TERMINAL_TOOL)(
    "a program at a terminal that ignores TERM and HUP is killed by stop, which says so",
    async () => {
      const script = readyScript({
        setUp: "trap '' TERM HUP",
        say: "echo ready >> $LOG",
        goesOn: "while :; do sleep 1; done",
      });
      const hung = machine.inTerminalRunning(["/bin/sh", "-c", script]);
      const program = Number(
        new TextDecoder().decode((await hung.stdout.getReader().read()).value).split("\n")[0],
      );
      await until(() => machine.logged().length === 1);
      await expect(machine.stop()).rejects.toThrow(
        new RegExp(`and were killed: (\\d+, )*${program}\\b`),
      );
      expect([...startTimes([program]).keys()]).toEqual([]);
    },
  );

  test.skipIf(!HAS_TERMINAL_TOOL)(
    "a stop that reaches a terminal before it could say its program still ends the program",
    async () => {
      const ENDED_BY_TERM = 7;
      const output = join(machine.home, "output");
      const pipe = fullPipe(output);
      try {
        const script = readyScript({
          setUp: `trap 'exit ${ENDED_BY_TERM}' TERM; trap '' HUP`,
          say: "echo $$ >> $LOG",
          goesOn: "while :; do sleep 0.1; done",
        });
        const terminal = machine.startTyped([
          ...["/bin/sh", "-c", 'exec "$@" > "$0"', output],
          ...TERMINAL_TOOL,
          ...["/bin/sh", "-c"],
          script,
        ]);
        const program = Number(await until(() => machine.logged()[0]));
        terminal.kill("SIGTERM");
        readSync(pipe, new Uint8Array(PIPE_BYTES));
        expect(await terminal.exited).toBe(ENDED_BY_TERM);
        expect([...startTimes([program]).keys()]).toEqual([]);
      } finally {
        closeSync(pipe);
      }
    },
  );

  describe("the wait after a force", () => {
    /** Milliseconds after which a kill ends its process, in place of the moment the system takes. */
    const KILL_LANDS_AFTER = 300;
    const lingering = () => {
      const sleep = Bun.spawn(["sleep", "99"], { detached: true });
      const identity = identityOf(sleep.pid);
      if (!identity) throw new Error("the sleep ended before it was read");
      return { sleep, identity };
    };

    test("lasts until what was forced is gone, not until the kill returns", async () => {
      const { sleep, identity } = lingering();
      const landed = Bun.sleep(KILL_LANDS_AFTER).then(() => sleep.kill("SIGKILL"));
      expect(await leftAfter(forcesOf([identity]))).toEqual([]);
      expect(startTimes([sleep.pid]).size).toBe(0);
      await landed;
    });

    test("lasts for a process in a session of its own too, once the parent that made it a member is gone", async () => {
      const parent = lingering();
      const child = lingering();
      parent.sleep.kill("SIGKILL");
      await parent.sleep.exited;
      const landed = Bun.sleep(KILL_LANDS_AFTER).then(() => child.sleep.kill("SIGKILL"));
      const roster = new Roster([child.identity]);
      expect(await leftAfter([{ root: parent.identity, roster }])).toEqual([]);
      expect(startTimes([child.sleep.pid]).size).toBe(0);
      await landed;
    });
  });

  test("a forced session ends whole, what left its group too, and the force names it all", async () => {
    // The leader keeps one sleep in its group and starts another in a session of its own: killing the leader's group
    // alone would leave that one.
    const leader = Bun.spawn(
      [
        process.execPath,
        "-e",
        'Bun.spawn(["sleep", "99"]); Bun.spawn(["sleep", "99"], { detached: true }); await Bun.sleep(99_000);',
      ],
      { detached: true },
    );
    const root = identityOf(leader.pid);
    if (!root) throw new Error("the session ended before it was read");
    try {
      const SLEEPS = 2;
      const members = await until(() => {
        const found = membersOf(sessionOf(root), root);
        return found.length === SLEEPS && found;
      });
      const { forced, survivors } = await forceSessions([root]);
      expect(survivors).toEqual([]);
      expect(new Set(forced)).toEqual(new Set([root.pid, ...members]));
      expect([...startTimes(forced).keys()]).toEqual([]);
    } finally {
      await forceSessions([root]);
    }
  });

  describe("stop and what a test leaves in its home", () => {
    /** A bound of a stop that names a leak is a full `STOP_BOUND` of waiting: more than the default of a test. */
    /** Milliseconds a process of the home lives after the stop begins, in the test of the wait. */
    const ENDS_BY_ITSELF_AFTER_MS = 300;

    test("a command left in its own session when the test ends is found, stopped, and fails the test with its pid", async () => {
      const leaky = new TestMachine();
      const root = realpathSync(leaky.home);
      const leader = await leaky.strandOne();
      await expect(leaky.stop()).rejects.toThrow(new RegExp(`left behind.*\\b${leader}\\b`));
      expect(startTimes([leader]).size).toBe(0);
      expect(leftInHome(system, root)).toEqual([]);
    });

    test("stop ends only what is in its own home: a folder that starts with its name is not in it", async () => {
      const sibling = `${machine.home}-other`;
      mkdirSync(sibling);
      const neighbour = Bun.spawn(["sleep", "99"], { cwd: sibling });
      try {
        await machine.stop();
        expect(neighbour.exitCode).toBeNull();
        expect(startTimes([neighbour.pid]).size).toBe(1);
      } finally {
        neighbour.kill("SIGKILL");
        await neighbour.exited;
        rmSync(sibling, { recursive: true });
      }
    });

    test("a new machine has nothing working in its home: git leaves no maintenance behind", () => {
      const fresh = new TestMachine();
      try {
        expect(leftInHome(system, realpathSync(fresh.home))).toEqual([]);
      } finally {
        rmSync(fresh.home, { recursive: true, force: true });
      }
    });

    test("a process of the home that ends by itself just after stop begins does not fail it", async () => {
      const lagging = new TestMachine();
      Bun.spawn(["sleep", String(ENDS_BY_ITSELF_AFTER_MS / SECOND)], {
        cwd: lagging.repository,
      });
      await lagging.stop();
    });

    test("a system that cannot list the processes fails the stop, and the home is removed", async () => {
      const blind = new TestMachine([], {
        system: {
          ...system,
          pids() {
            throw new NoAnswer("no list");
          },
        },
      });
      // Caught, not matched: a removal that failed would be the `cause`, and its errno must show in the report.
      const failure = await failureOf(blind.stop());
      expect(failure).toBeInstanceOf(NoAnswer);
      expect(failure instanceof Error && failure.cause).toBeUndefined();
      expect(existsSync(blind.home)).toBe(false);
    });

    test("a failure that already has a cause is told with the failure of the removal, never overwritten", async () => {
      const earlier = new Error("earlier");
      const busy = new Error(BUSY_MESSAGE);
      const both = new TestMachine([], {
        system: {
          ...system,
          pids() {
            throw new NoAnswer("no list", { cause: earlier });
          },
        },
        removeHome() {
          throw busy;
        },
      });
      try {
        const failure = await failureOf(both.stop());
        expect(failure).toBeInstanceOf(AggregateError);
        const [first, second] = failure instanceof AggregateError ? failure.errors : [];
        expect(first).toBeInstanceOf(NoAnswer);
        expect(first instanceof Error && first.cause).toBe(earlier);
        expect(second).toBe(busy);
      } finally {
        rmSync(both.home, { recursive: true, force: true });
      }
    });

    test("a home that cannot be removed does not hide a leak: the failure of the removal is its cause", async () => {
      const busy = new Error(BUSY_MESSAGE);
      const stuck = new TestMachine([], {
        removeHome() {
          throw busy;
        },
      });
      const leader = await stuck.strandOne();
      try {
        const failure = await failureOf(stuck.stop());
        expect(failure).toBeInstanceOf(Error);
        expect(failure instanceof Error && failure.message).toMatch(/left behind/);
        expect(failure instanceof Error && failure.cause).toBe(busy);
      } finally {
        expect(startTimes([leader]).size).toBe(0);
        rmSync(stuck.home, { recursive: true, force: true });
      }
    });

    test("a home that cannot be removed fails the stop by itself when nothing else failed", async () => {
      const busy = new Error(BUSY_MESSAGE);
      const stuck = new TestMachine([], {
        removeHome() {
          throw busy;
        },
      });
      try {
        await expect(stuck.stop()).rejects.toBe(busy);
      } finally {
        rmSync(stuck.home, { recursive: true, force: true });
      }
    });
  });
});

describe("leftInHome", () => {
  const ROOT = "/home/one";
  const SAME_START = "same";

  test("keeps a process only when its start is the same before and after its folder is read", () => {
    let folderRead = false;
    const reused = {
      ...system,
      pids: () => [1, 2],
      // The first process is given to another while its folder is read: only a start read after the folder shows it.
      startOf: (pid: number) => (pid === 1 ? (folderRead ? "after" : "before") : SAME_START),
      cwdOf: () => {
        folderRead = true;
        return ROOT;
      },
    };
    expect(leftInHome(reused, ROOT)).toEqual([{ pid: 2, born: SAME_START }]);
  });

  test("does not list a process that has ended or whose folder is not told, and reads no folder of an ended one", () => {
    const folders: number[] = [];
    const ended = {
      ...system,
      pids: () => [1, 2],
      startOf: (pid: number) => (pid === 1 ? undefined : SAME_START),
      cwdOf: (pid: number) => {
        folders.push(pid);
        return pid === 1 ? ROOT : undefined;
      },
    };
    expect(leftInHome(ended, ROOT)).toEqual([]);
    expect(folders).toEqual([2]);
  });
});
