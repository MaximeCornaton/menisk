import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { identityOf, membersOf, startTimes } from "../../src/adapters/processes.ts";
import { until } from "../until.ts";
import { forceSessions, HAS_TERMINAL_TOOL, leftAfter, sessionOf, TestMachine } from "./machine.ts";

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

  test("a forced session ends whole: its leader and what it started, and the force names them", async () => {
    const leader = Bun.spawn(["/bin/sh", "-c", "sleep 99 & sleep 99; wait"], { detached: true });
    const root = identityOf(leader.pid);
    if (!root) throw new Error("the session ended before it was read");
    const SLEEPS = 2;
    const members = await until(() => {
      const found = membersOf(sessionOf(root), root);
      return found.length === SLEEPS && found;
    });
    const { forced, survivors } = await forceSessions([root]);
    expect(survivors).toEqual([]);
    expect(new Set(forced)).toEqual(new Set([root.pid, ...members]));
    expect([...startTimes(forced).keys()]).toEqual([]);
  });
});
