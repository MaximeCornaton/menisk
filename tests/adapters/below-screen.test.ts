import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loweringSelf } from "../../src/adapters/windows/below-screen.ts";
import { BELOW_SCREEN } from "../../src/domain/system.ts";
import { onWindows } from "../platform.ts";

describe("Windows lowers this process, then the command is spawned", () => {
  /** What this process has, as `node:os` would say, and the order in which it was set and the command spawned. */
  function started(current: number | Error, refuse = false) {
    const seen: string[] = [];
    const result = loweringSelf({
      get: () => {
        if (current instanceof Error) throw current;
        return current;
      },
      set: (priority) => {
        if (refuse) throw new Error("EPERM");
        seen.push(`set ${priority}`);
      },
    }).start(["tsc", "-b"], (argv) => {
      seen.push(`spawn ${argv.join(" ")}`);
      return "spawned";
    });
    return { seen, result };
  }

  // Anything the command starts is created below the screen only if the priority is in place before the command.
  test("the priority is lowered to the level before the command is created", () => {
    expect(started(0).seen).toEqual([`set ${BELOW_SCREEN}`, "spawn tsc -b"]);
  });

  test("a process already as low, or lower, is not raised", () => {
    expect(started(BELOW_SCREEN).seen).toEqual(["spawn tsc -b"]);
    expect(started(19).seen).toEqual(["spawn tsc -b"]);
  });

  test("a priority that is not ours to change leaves the command to run as it is", () => {
    expect(started(0, true).seen).toEqual(["spawn tsc -b"]);
    expect(started(new Error("EPERM")).seen).toEqual(["spawn tsc -b"]);
  });

  test("it gives what the spawn gives", () => {
    expect(started(0).result).toBe("spawned");
  });
});

/** The highest number on the scale of `nice` that every system keeps a priority within. */
const LOWEST_PRIORITY = 19;

describe("a command started below the screen", () => {
  // `nice` adds the level to the one of the caller; Windows lowers the caller to the level. It is started by a
  // process of its own, which is the one Windows lowers: the runner of the tests never is.
  test("both the command and what it starts run that far below the screen", async () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-priority-"));
    try {
      const starter = Bun.spawn(
        [process.execPath, "--no-env-file", join(import.meta.dir, "launch-priority.ts"), folder],
        { stdout: "ignore", stderr: "inherit" },
      );
      expect(await starter.exited).toBe(0);
      const said = (name: string) => Number(readFileSync(join(folder, name), "utf8"));
      const from = said("starter");
      const expected = onWindows ? BELOW_SCREEN : Math.min(LOWEST_PRIORITY, from + BELOW_SCREEN);
      // Otherwise a command started with no priority at all would reach it, and the test would prove nothing.
      expect(expected).toBeGreaterThan(from);
      expect([said("command"), said("below")].map((priority) => priority >= expected)).toEqual([
        true,
        true,
      ]);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
