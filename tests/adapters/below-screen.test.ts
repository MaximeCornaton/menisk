import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { belowScreenWith } from "../../src/adapters/posix/priority.ts";
import { launch } from "../../src/adapters/processes.ts";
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
  // Windows lowers the child just after it starts: the child looks until it is lowered, then says what it got.
  const REPORT = `
    import { getPriority } from "node:os";
    import { writeFileSync } from "node:fs";
    const deadline = Date.now() + 5000;
    while (getPriority() < ${BELOW_SCREEN} && Date.now() < deadline) await Bun.sleep(20);
    writeFileSync(process.argv[1], String(getPriority()));
  `;

  // At least: this test may itself run below the screen (under `menisk run`), and nice adds up.
  test("runs at the priority that is asked or lower, on every system", async () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-priority-"));
    const report = join(folder, "priority");
    try {
      const child = launch([...bun(REPORT), report], process.env);
      await child.exited;
      expect(Number(readFileSync(report, "utf8"))).toBeGreaterThanOrEqual(BELOW_SCREEN);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
