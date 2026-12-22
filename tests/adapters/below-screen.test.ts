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
        const variants: Record<
          string,
          Bun.SpawnOptions.OptionsObject<
            "ignore" | "inherit",
            "ignore" | "inherit",
            "ignore" | "inherit"
          >
        > = {
          "ignore/noenv": { stdout: "ignore", stderr: "inherit" },
          "inherit/env": { stdio: ["inherit", "inherit", "inherit"], env: process.env },
          "inherit/noenv": { stdio: ["inherit", "inherit", "inherit"] },
          "ignore/env": { stdout: "ignore", stderr: "inherit", env: process.env },
          "stdin ignore": { stdio: ["ignore", "ignore", "inherit"] },
        };
        const sleepers: Bun.Subprocess[] = [];
        for (const [name, options] of Object.entries(variants)) {
          const sleeper = Bun.spawn(
            belowScreen.command([process.execPath, "-e", "await Bun.sleep(8000)"]),
            options,
          );
          sleepers.push(sleeper);
          await Bun.sleep(1500);
          console.error(
            "DIAG",
            name,
            Bun.spawnSync(["ps", "-o", "ni=", "-p", String(sleeper.pid)])
              .stdout.toString()
              .trim(),
          );
        }
        console.error(
          "DIAG shell",
          Bun.spawnSync(["/usr/bin/nice", "-n", "10", "/bin/sh", "-c", "ps -o ni= -p $$"])
            .stdout.toString()
            .trim(),
          "nice alone:",
          Bun.spawnSync(["/usr/bin/nice"]).stdout.toString().trim(),
          "nice -n 10 nice:",
          Bun.spawnSync(["/usr/bin/nice", "-n", "10", "/usr/bin/nice"]).stdout.toString().trim(),
        );
        for (const sleeper of sleepers) sleeper.kill();
        await child.exited;
        expect(Number(readFileSync(report, "utf8"))).toBeGreaterThanOrEqual(BELOW_SCREEN);
      } finally {
        rmSync(folder, { recursive: true });
      }
    },
    LOWERED_WITHIN_MS + 10_000,
  );
});
