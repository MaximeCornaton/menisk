import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { getPriority, tmpdir } from "node:os";
import { join } from "node:path";
import { BELOW_SCREEN, lowerSelfThenSpawn } from "../../src/adapters/priority.ts";

describe("this process is lowered, then the command is spawned", () => {
  /** What this process has, as `node:os` would say, and the order in which it was set and the command spawned. */
  function started(current: number | Error, refuse = false) {
    const seen: string[] = [];
    const result = lowerSelfThenSpawn(
      BELOW_SCREEN,
      {
        get: () => {
          if (current instanceof Error) throw current;
          return current;
        },
        set: (priority) => {
          if (refuse) throw new Error("EPERM");
          seen.push(`set ${priority}`);
        },
      },
      () => {
        seen.push("spawn");
        return "spawned";
      },
    );
    return { seen, result };
  }

  // Anything the command starts is created below the screen only if the priority is in place before the command.
  test("the priority is lowered to the level before the command is created", () => {
    expect(started(0).seen).toEqual([`set ${BELOW_SCREEN}`, "spawn"]);
  });

  test("a process already as low, or lower, is not raised", () => {
    expect(started(BELOW_SCREEN).seen).toEqual(["spawn"]);
    expect(started(19).seen).toEqual(["spawn"]);
  });

  test("a priority that is not ours to change leaves the command to run as it is", () => {
    expect(started(0, true).seen).toEqual(["spawn"]);
    expect(started(new Error("EPERM")).seen).toEqual(["spawn"]);
  });

  test("it gives what the spawn gives", () => {
    expect(started(0).result).toBe("spawned");
  });
});

/** The highest number on the scale of `nice`, which a system keeps a priority within. */
const LOWEST_PRIORITY = 19;
/** One class of Windows below the one it is in: classes are this far apart on the scale of `nice`. */
const ONE_CLASS_LOWER = 10;

describe("a command started below the screen", () => {
  // The level asked is strictly below what this process has (the runner of the tests may sit below normal already),
  // so that a command started with no priority at all would not reach it: the test proves the lowering wherever it
  // runs. It is started by a process of its own, which is lowered: the runner of the tests never is.
  const asked = Math.min(LOWEST_PRIORITY, getPriority() + ONE_CLASS_LOWER);

  test("both the command and what it starts run at the level that is asked, or lower", async () => {
    expect(asked).toBeGreaterThan(getPriority());
    const folder = mkdtempSync(join(tmpdir(), "menisk-priority-"));
    try {
      const starter = Bun.spawn(
        [
          process.execPath,
          "--no-env-file",
          join(import.meta.dir, "launch-priority.ts"),
          folder,
          String(asked),
        ],
        { stdout: "ignore", stderr: "inherit" },
      );
      expect(await starter.exited).toBe(0);
      const said = (name: string) => Number(readFileSync(join(folder, name), "utf8"));
      expect([said("command"), said("below")].map((priority) => priority >= asked)).toEqual([
        true,
        true,
      ]);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
