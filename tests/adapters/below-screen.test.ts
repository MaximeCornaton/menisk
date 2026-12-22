import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { getPriority, tmpdir } from "node:os";
import { join } from "node:path";
import { belowScreenWith } from "../../src/adapters/posix/priority.ts";
import { system } from "../../src/adapters/system.ts";
import { windowsBelowScreenWith } from "../../src/adapters/windows/priority.ts";
import { BELOW_SCREEN } from "../../src/domain/system.ts";
import { bun } from "../children.ts";

describe("the priority below the screen on a POSIX system", () => {
  test("a command goes below the screen in priority with nice", () => {
    expect(belowScreenWith("/bin/nice").command(["tsc", "-b"])).toEqual([
      "/bin/nice",
      "-n",
      String(BELOW_SCREEN),
      "tsc",
      "-b",
    ]);
  });

  test("without nice in the path it still runs", () => {
    expect(belowScreenWith(null).command(["tsc", "-b"])).toEqual(["tsc", "-b"]);
  });
});

describe("the priority of a command on Windows", () => {
  /** What a process has, as `node:os` would say, and what was set. */
  const priorities = (current: number | Error) => {
    const set: [number, number][] = [];
    return {
      set,
      get: () => {
        if (current instanceof Error) throw current;
        return current;
      },
      put: (pid: number, priority: number) => {
        set.push([pid, priority]);
      },
    };
  };
  const lowered = (current: number | Error) => {
    const seen = priorities(current);
    windowsBelowScreenWith({ get: seen.get, set: seen.put }).started(7);
    return seen.set;
  };

  test("a command at the normal priority is lowered to the one below the screen", () => {
    expect(lowered(0)).toEqual([[7, BELOW_SCREEN]]);
  });

  test("a command already as low, or lower, is not raised", () => {
    expect(lowered(BELOW_SCREEN)).toEqual([]);
    expect(lowered(19)).toEqual([]);
  });

  test("a command that has ended, or that is not ours to change, is left as it is", () => {
    expect(lowered(new Error("ESRCH"))).toEqual([]);
    const refusing = {
      get: () => 0,
      set: () => {
        throw new Error("EPERM");
      },
    };
    expect(() => windowsBelowScreenWith(refusing).started(7)).not.toThrow();
  });

  test("its command is the one it was given", () => {
    expect(windowsBelowScreenWith({ get: () => 0, set() {} }).command(["tsc", "-b"])).toEqual([
      "tsc",
      "-b",
    ]);
  });
});

describe("a command started below the screen", () => {
  // A loaded machine starts a program slowly, and Windows lowers the child just after it starts: the child looks
  // until it is lowered, for this long at most, then says what it got.
  const LOWERED_WITHIN_MS = 20_000;
  // `nice` adds to the priority of whoever starts the command, and a Mac of CI runs its shell at -10: the least
  // that the child may have is what this process has, plus the priority below the screen, up to that priority.
  const asked = Math.min(BELOW_SCREEN, getPriority() + BELOW_SCREEN);
  const REPORT = `
    import { getPriority } from "node:os";
    import { writeFileSync } from "node:fs";
    const deadline = Date.now() + ${LOWERED_WITHIN_MS};
    while (getPriority() < ${asked} && Date.now() < deadline) await Bun.sleep(20);
    writeFileSync(process.argv[1], String(getPriority()));
  `;

  test(
    "runs at the priority that is asked, or lower",
    async () => {
      const folder = mkdtempSync(join(tmpdir(), "menisk-priority-"));
      const report = join(folder, "priority");
      try {
        const { belowScreen } = system;
        const child = Bun.spawn(belowScreen.command([...bun(REPORT), report]), {
          stdout: "ignore",
          stderr: "inherit",
        });
        belowScreen.started(child.pid);
        await child.exited;
        expect(Number(readFileSync(report, "utf8"))).toBeGreaterThanOrEqual(asked);
      } finally {
        rmSync(folder, { recursive: true });
      }
    },
    LOWERED_WITHIN_MS + 10_000,
  );
});
