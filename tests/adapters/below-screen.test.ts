import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { getPriority, tmpdir } from "node:os";
import { join } from "node:path";
import { belowScreenWith } from "../../src/adapters/posix/priority.ts";
import { windowsBelowScreenWith } from "../../src/adapters/windows/priority.ts";
import { BELOW_SCREEN } from "../../src/domain/system.ts";

describe("the priority below the screen on a POSIX system", () => {
  test("a command goes below the screen in priority with nice", () => {
    const spawned = belowScreenWith("/bin/nice").start(["tsc", "-b"], (command) => command);
    expect(spawned).toEqual(["/bin/nice", "-n", String(BELOW_SCREEN), "tsc", "-b"]);
  });

  test("without nice in the path it still runs", () => {
    expect(belowScreenWith(null).start(["tsc", "-b"], (command) => command)).toEqual(["tsc", "-b"]);
  });

  test("gives what the spawn gives", () => {
    expect(belowScreenWith(null).start(["tsc"], () => 42)).toBe(42);
  });
});

describe("the priority of a command on Windows", () => {
  /** What this process has, as `node:os` would say, and the order in which it was set and the command spawned. */
  function started(current: number | Error, refuse = false) {
    const seen: string[] = [];
    const below = windowsBelowScreenWith({
      get: () => {
        if (current instanceof Error) throw current;
        return current;
      },
      set: (priority) => {
        if (refuse) throw new Error("EPERM");
        seen.push(`set ${priority}`);
      },
    });
    const command = below.start(["tsc", "-b"], (spawned) => {
      seen.push("spawn");
      return spawned;
    });
    return { seen, command };
  }

  // Anything the command starts is created below the screen only if the priority is in place before the command.
  test("this process is lowered to the one below the screen before the command is created", () => {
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

  test("its command is the one it was given", () => {
    expect(started(0).command).toEqual(["tsc", "-b"]);
  });
});

describe("a command started below the screen", () => {
  // `nice` adds to the priority of whoever starts the command, and a Mac of CI runs its shell at -10: the least
  // that a command may have is what its starter has, plus the priority below the screen, up to that priority.
  const asked = Math.min(BELOW_SCREEN, getPriority() + BELOW_SCREEN);

  // The starter runs in a process of its own: on Windows it is lowered, and this one would run below normal.
  test("both the command and what it starts run at the priority that is asked, or lower", async () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-priority-"));
    try {
      const starter = Bun.spawn(
        [process.execPath, "--no-env-file", join(import.meta.dir, "launch-priority.ts"), folder],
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
