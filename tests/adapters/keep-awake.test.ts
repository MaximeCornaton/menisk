import { describe, expect, test } from "bun:test";
import { holdAwake as holdOnLinux } from "../../src/adapters/linux/awake.ts";
import { holdAwake as holdOnMacos } from "../../src/adapters/macos/awake.ts";

const PID = 4242;
/** The flags of `caffeinate` that hold more than idle sleep: system, display, disk, user activity. */
const STRONGER_THAN_IDLE = ["-s", "-d", "-m", "-u"];

describe("what holds the machine awake", () => {
  test("macOS: caffeinate holds idle sleep only, and ends with the pid", () => {
    expect(holdOnMacos(PID)).toEqual(["caffeinate", "-i", "-w", String(PID)]);
  });

  test.each(STRONGER_THAN_IDLE)("macOS: caffeinate never takes %s", (flag) => {
    expect(holdOnMacos(PID)).not.toContain(flag);
  });

  test("Linux: systemd-inhibit holds idle only, and ends with the pid", () => {
    expect(holdOnLinux(PID)).toEqual([
      "systemd-inhibit",
      "--what=idle",
      "--who=menisk",
      "--why=a job waits or runs",
      "--mode=block",
      "tail",
      `--pid=${PID}`,
      "-f",
      "/dev/null",
    ]);
  });
});
