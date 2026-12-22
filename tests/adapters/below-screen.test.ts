import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { belowScreenWith } from "../../src/adapters/posix/priority.ts";
import { system } from "../../src/adapters/system.ts";
import { BELOW_SCREEN } from "../../src/domain/system.ts";
import { bun } from "../children.ts";
import { onWindows } from "../platform.ts";

describe("the priority below the screen on a POSIX system", () => {
  test.skipIf(onWindows)("a command goes below the screen in priority with nice", () => {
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

describe("a command started below the screen", () => {
  // A loaded machine starts a program slowly, and Windows lowers the child just after it starts: the child looks
  // until it is lowered, for this long at most, then says what it got.
  const LOWERED_WITHIN_MS = 20_000;
  const REPORT = `
    import { getPriority } from "node:os";
    import { writeFileSync } from "node:fs";
    const deadline = Date.now() + ${LOWERED_WITHIN_MS};
    while (getPriority() < ${BELOW_SCREEN} && Date.now() < deadline) await Bun.sleep(20);
    writeFileSync(process.argv[1], String(getPriority()));
  `;

  // At least: this test may itself run below the screen (under `menisk run`), and nice adds up.
  test(
    "runs at the priority that is asked or lower, on every system",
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
        await Bun.sleep(2000);
        console.error(
          "DIAG",
          JSON.stringify(belowScreen.command(["x"])),
          Bun.spawnSync([
            "ps",
            "-o",
            "pid,ppid,ni,nice,command",
            "-p",
            String(child.pid),
          ]).stdout.toString(),
          Bun.spawnSync(["ps", "-o", "pid,ppid,ni,command", "-x"])
            .stdout.toString()
            .split("\n")
            .filter((l) => l.includes("menisk-priority"))
            .join("|"),
        );
        await child.exited;
        expect(Number(readFileSync(report, "utf8"))).toBeGreaterThanOrEqual(BELOW_SCREEN);
      } finally {
        rmSync(folder, { recursive: true });
      }
    },
    LOWERED_WITHIN_MS + 10_000,
  );
});
