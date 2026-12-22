import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { startTimes } from "../../src/adapters/processes.ts";
import { until } from "../until.ts";
import { aliveAfterKill, HAS_TERMINAL_TOOL, TestMachine } from "./machine.ts";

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

  test("the wait after a kill lasts until a process that was killed is gone, not until the kill returns", async () => {
    const lingering = Bun.spawn(["sleep", "99"]);
    const KILL_LANDS_AFTER = 300;
    const landed = Bun.sleep(KILL_LANDS_AFTER).then(() => lingering.kill("SIGKILL"));
    expect(startTimes([lingering.pid]).has(lingering.pid)).toBe(true);
    expect(await aliveAfterKill([], [lingering.pid])).toEqual([]);
    await landed;
  });
});
