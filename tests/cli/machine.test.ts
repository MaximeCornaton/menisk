import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { membersOf } from "../../src/adapters/containers.ts";
import { identityOf, startTimes } from "../../src/adapters/processes.ts";
import { sessionLedBy } from "../../src/domain/container.ts";
import { bun, WAIT } from "../children.ts";
import { onWindows } from "../platform.ts";
import { until } from "../until.ts";
import { forceSessions, HAS_TERMINAL_TOOL, holdingOf, leftAfter, TestMachine } from "./machine.ts";

/** Milliseconds a test that starts programs has: Windows takes seconds to start a few of them. */
const PROGRAMS_BOUND = 60_000;

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine([]);
});
afterEach(() => machine.stop());

describe("the test machine", () => {
  test.skipIf(!HAS_TERMINAL_TOOL)(
    "a program at a terminal that ignores TERM and HUP is killed by stop, which says so",
    async () => {
      const hung = machine.inTerminalRunning([
        "/bin/sh",
        "-c",
        "trap '' TERM HUP; echo ready >> $LOG; while :; do sleep 1; done",
      ]);
      const program = Number(
        new TextDecoder().decode((await hung.stdout.getReader().read()).value).split("\n")[0],
      );
      await until(() => machine.logged().length === 1);
      await expect(machine.stop()).rejects.toThrow(
        new RegExp(`and were killed: (\\d+, )*${program}\\b`),
      );
      expect([...startTimes([program]).keys()]).toEqual([]);
    },
    60_000,
  );

  test("the wait after a force lasts until what was forced is gone, not until the kill returns", async () => {
    const lingering = Bun.spawn(["sleep", "99"], { detached: true });
    const root = identityOf(lingering.pid);
    if (!root) throw new Error("the sleep ended before it was read");
    const KILL_LANDS_AFTER = 300;
    const landed = Bun.sleep(KILL_LANDS_AFTER).then(() => lingering.kill("SIGKILL"));
    expect(await leftAfter([root])).toEqual([]);
    await landed;
  });

  test(
    "forcing the root of a program ends it and all it started, on every system",
    async () => {
      // The leader says the pid of the program it started: a system may hold more than those two (a console host).
      const leader = Bun.spawn(
        bun(`console.log(Bun.spawn(${JSON.stringify(bun(WAIT))}).pid); ${WAIT}`),
        { detached: true, stdout: "pipe" },
      );
      const root = identityOf(leader.pid);
      if (!root) throw new Error("the program ended before it was read");
      try {
        const started = Number(
          new TextDecoder().decode((await leader.stdout.getReader().read()).value).trim(),
        );
        const members = await until(() => {
          const held = holdingOf(root);
          return held.includes(started) && held;
        });
        expect(members).toContain(root.pid);
        const { forced, survivors } = await forceSessions([root]);
        expect(survivors).toEqual([]);
        expect(new Set(forced)).toEqual(new Set(members));
        expect([...startTimes(forced).keys()]).toEqual([]);
      } finally {
        await forceSessions([root]);
      }
    },
    PROGRAMS_BOUND,
  );

  // A session led by a guard: Windows keeps no container yet.
  test.skipIf(onWindows)(
    "a forced session ends whole, what left its group too, and the force names it all",
    async () => {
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
          const found = membersOf(sessionLedBy(root), root);
          return found.length === SLEEPS && found;
        });
        const { forced, survivors } = await forceSessions([root]);
        expect(survivors).toEqual([]);
        expect(new Set(forced)).toEqual(new Set([root.pid, ...members]));
        expect([...startTimes(forced).keys()]).toEqual([]);
      } finally {
        await forceSessions([root]);
      }
    },
  );
});
