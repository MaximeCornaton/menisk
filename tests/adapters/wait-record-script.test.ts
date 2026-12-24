import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  dayOf,
  encodeLine,
  fileOf,
  type HistogramLine,
  RECORD_DAYS,
  RECORD_FILE_BYTES,
  RECORD_VERSION,
  WAIT_RECORD_FOLDER,
} from "../../src/domain/wait-record.ts";
import { homeEnv } from "../children.ts";
import { unreadable } from "../denied.ts";

setDefaultTimeout(60_000);

const SCRIPT = join(import.meta.dir, "..", "..", "scripts", "wait-record.ts");
const today = dayOf(Date.now());

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "menisk-script-"));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const line = (over: Partial<HistogramLine>): HistogramLine => ({
  act: "start",
  day: today,
  budget: 60_000,
  served: {},
  gaveUp: 0,
  ...over,
});

/** Writes each line in its day file of the folder, as the adapter names them. */
function write(folder: string, lines: readonly HistogramLine[]): void {
  mkdirSync(folder, { recursive: true });
  for (const one of lines) writeFileSync(join(folder, fileOf(one)), encodeLine(one), { flag: "a" });
}

async function run(...args: string[]) {
  const child = Bun.spawn([process.execPath, "--no-env-file", SCRIPT, ...args], {
    env: homeEnv(home),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [output, errors, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { output, errors, code };
}

describe("the script that reads the record", () => {
  const folder = () => join(home, ".menisk", WAIT_RECORD_FOLDER);

  test("merges the days of each budget, and says what it could not read and which files are full", async () => {
    write(folder(), [
      line({ served: { 1: 50 } }),
      // A gap of days: the two are one group.
      line({ day: today - 3, served: { 100: 48 }, gaveUp: 2 }),
      line({ budget: 50, served: { 10: 1 }, gaveUp: 1 }),
      // Out of the window, and dated after today: neither is read.
      line({ day: today - RECORD_DAYS, served: { 2000: 1_000 } }),
      line({ day: today + 1, served: { 2000: 1_000 } }),
    ]);
    // What is no file, and what is gone when it is read, are skipped.
    mkdirSync(join(folder(), fileOf(line({ act: "pass" }))));
    symlinkSync(join(home, "gone"), join(folder(), fileOf(line({ act: "track" }))));
    writeFileSync(join(folder(), fileOf(line({}))), '{"act":"sta', { flag: "a" });
    const full = fileOf(line({ act: "end" }));
    write(folder(), [line({ act: "end", served: { 5: 1 } })]);
    truncateSync(join(folder(), full), RECORD_FILE_BYTES);
    // Another version of the record is another table of bounds.
    write(join(home, ".menisk", `waits-${RECORD_VERSION + 1}`), [line({ served: { 1: 900 } })]);
    const { output, errors, code } = await run();
    expect([errors, code]).toEqual(["", 0]);
    expect(output.split("\n")).toEqual([
      "end budget 60000 ms: 1 acts, 1 served, gave up 0.0%",
      "  p50 <= 5 ms, p90 <= 5 ms, p99 <= 5 ms",
      "  above: 1 ms 100.0%, 2 ms 100.0%",
      "start budget 50 ms: 2 acts, 1 served, gave up 50.0%",
      "  p50 <= 10 ms, p90 >= 50 ms, p99 >= 50 ms",
      "  above: 1 ms 100.0%, 2 ms 100.0%, 5 ms 100.0%, 10 ms 50.0%, 20 ms 50.0%",
      "start budget 60000 ms: 100 acts, 98 served, gave up 2.0%",
      "  p50 <= 1 ms, p90 <= 100 ms, p99 >= 60000 ms",
      "  above: 1 ms 50.0%, 2 ms 50.0%, 5 ms 50.0%, 10 ms 50.0%, 20 ms 50.0%, 50 ms 50.0%, 100 ms 2.0%, 200 ms 2.0%, 500 ms 2.0%, 1000 ms 2.0%, 2000 ms 2.0%, 5000 ms 2.0%, 10000 ms 2.0%, 20000 ms 2.0%",
      // The full file holds one line and then what was cut: a second line that cannot be read.
      "Lines that could not be read: 2.",
      `Full files, their day has no end in the record: ${full}.`,
      `Dated after today and not read, each day of them holds one of the ${RECORD_DAYS} kept until removed: ${fileOf(line({ day: today + 1 }))}.`,
      expect.stringContaining(
        "Not counted: the acts hook and explain, acts that took no lock because theirs failed for another reason than being held,",
      ),
      "",
    ]);
  });

  test("names a file it is not allowed to read, and reads the others", async () => {
    write(folder(), [line({ served: { 1: 1 } }), line({ act: "end", served: { 1: 1 } })]);
    const closed = fileOf(line({ act: "end" }));
    const restore = unreadable(join(folder(), closed), "file");
    const { output, code } = await run().finally(restore);
    expect(code).toBe(0);
    expect(output.split("\n")[0]).toBe("start budget 60000 ms: 1 acts, 1 served, gave up 0.0%");
    expect(output).toContain(`Files that could not be read: ${closed}.\n`);
  });

  test("--days reads that many days, today among them", async () => {
    write(folder(), [
      line({ served: { 1: 1 } }),
      line({ day: today - 1, served: { 1: 1 } }),
      line({ day: today - 2, served: { 1: 5 } }),
    ]);
    const { output } = await run("--days", "2");
    expect(output.split("\n")[0]).toBe("start budget 60000 ms: 2 acts, 2 served, gave up 0.0%");
  });

  test("says that there is no record, and refuses a number of days it does not keep", async () => {
    const empty = await run("--days", "1");
    expect(empty.output.split("\n")[0]).toBe("No record of the last 1 days.");
    expect(empty.code).toBe(0);
    for (const days of ["0", `${RECORD_DAYS + 1}`, "1.5"]) {
      const refused = await run("--days", days);
      expect([days, refused.code, refused.output]).toEqual([days, 2, ""]);
    }
  });
});
