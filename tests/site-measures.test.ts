import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Refusal } from "../scripts/refusal.ts";
import { hundredthsOf, measuredSource, runsIn, sidesOfBalance } from "../scripts/site-measures.ts";
import { PARTS } from "../site/measured.ts";
import { openQueue } from "../src/adapters/queue/queue-store.ts";
import { DATA_FOLDER } from "../src/domain/places.ts";
import type { Remembered } from "../src/domain/stored-queue.ts";
import { DAY } from "../src/domain/units.ts";
import { endOf, inAct, remembered, simulatedProcess, taskNamed } from "./support.ts";

const SCRIPT = join(import.meta.dir, "..", "scripts", "site-measures.ts");
const NOW = Date.now();
/** A word of the name of a task, which no line of the script may hold. */
const PRIVATE = "undisclosed";

let home: string;
let path: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "menisk-measures-"));
  path = join(home, DATA_FOLDER, "queue.db");
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

/** A queue file whose history holds these rows, each written at its time, in this order. */
function history(rows: readonly { at: number; peak: Remembered["peak"] }[]): void {
  mkdirSync(join(home, DATA_FOLDER), { recursive: true });
  const store = openQueue(path, simulatedProcess());
  for (const { at, peak } of rows)
    inAct(store, () =>
      store.history.remember(remembered({ peak, task: taskNamed(`${PRIVATE} tests`) }), at),
    );
  store.close();
}

async function run(...args: string[]) {
  const child = Bun.spawn([process.execPath, "--no-env-file", SCRIPT, ...args], {
    env: { HOME: home, TMPDIR: home },
    stdout: "pipe",
    stderr: "pipe",
  });
  return endOf(child);
}

describe("the commands read from a queue", () => {
  test("are those with a peak, up to now", () => {
    history([
      { at: NOW - 2, peak: 1.5 },
      { at: NOW - 1, peak: null },
      { at: NOW, peak: 0.5 },
      { at: NOW + DAY, peak: 9 },
    ]);
    expect(runsIn(path, NOW)).toEqual([
      { peak: 1.5, at: NOW - 2 },
      { peak: 0.5, at: NOW },
    ]);
  });

  test("leaves the file as it was", () => {
    history([{ at: NOW, peak: 1 }]);
    const before = readFileSync(path);
    runsIn(path, NOW);
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  test("makes no file where there is none", () => {
    mkdirSync(join(home, DATA_FOLDER));
    expect(() => runsIn(path, NOW)).toThrow(Refusal);
    expect(existsSync(path)).toBe(false);
  });

  test.each(["", "  ", ":memory:"])("refuses %j, which names no file", (none) => {
    expect(() => runsIn(none, NOW)).toThrow(Refusal);
  });

  test("keeps a fault that is not of SQLite as it is, and no refusal", () => {
    history([{ at: NOW, peak: 1 }]);
    const fault = new TypeError("a bug");
    const broken = spyOn(Database.prototype, "query").mockImplementation(() => {
      throw fault;
    });
    try {
      expect(() => runsIn(path, NOW)).toThrow(fault);
      expect(() => runsIn(path, NOW)).not.toThrow(Refusal);
    } finally {
      broken.mockRestore();
    }
  });
});

describe("the cubes of the balance", () => {
  test("weigh the mean of each hundredth of the commands, from the biggest", () => {
    const peaks = Array.from({ length: 2 * PARTS }, (_, at) => at + 1);
    const hundredths = hundredthsOf(peaks);
    expect(hundredths).toHaveLength(PARTS);
    expect([hundredths[0], hundredths.at(-1)]).toEqual([199.5, 1.5]);
    expect(() => hundredthsOf(peaks.slice(0, PARTS - 1))).toThrow(Refusal);
  });

  test("are big while they are needed to hold half the memory, and each side is cut the same way", () => {
    // The ten biggest hold 90 GB of 180: half exactly, which is enough.
    const hundredths = [...Array(10).fill(9), ...Array(90).fill(1)];
    expect(sidesOfBalance(hundredths)).toEqual({
      big: [
        { cubes: 5, memory: 9 },
        { cubes: 5, memory: 9 },
      ],
      small: [
        { cubes: 45, memory: 1 },
        { cubes: 45, memory: 1 },
      ],
    });
  });

  test("make one pile of a side that one cube holds half of", () => {
    const { big, small } = sidesOfBalance([1000, ...Array(PARTS - 1).fill(1)]);
    expect(big).toEqual([{ cubes: 1, memory: 1000 }]);
    expect(small.map(({ cubes }) => cubes)).toEqual([50, 49]);
  });
});

test("the figures are written with their days, first then last, and two decimals", () => {
  const day = (date: string) => Date.parse(`${date}T12:00:00Z`);
  const runs = Array.from({ length: PARTS }, (_, at) => ({
    peak: 1.234,
    at: day(at === 1 ? "2026-01-02" : "2026-01-05"),
  }));
  const written = measuredSource(runs);
  expect(written).toContain("from 2026-01-02 to 2026-01-05 (UTC)");
  expect(written).toContain(", memory: 1.23 }");
});

describe("the script", () => {
  const peaks = Array.from({ length: PARTS + 20 }, (_, at) => (at < 10 ? 5 : 0.5));

  test("prints the figures of the queue of this machine, and nothing of its commands", async () => {
    history(peaks.map((peak) => ({ at: NOW, peak })));
    const { code, output } = await run();
    expect(code).toBe(0);
    expect(output).toBe(`${measuredSource(runsIn(path, Date.now()))}\n`);
    expect(output).toContain(`export const COMMANDS_MEASURED = ${peaks.length};`);
    expect(output).not.toContain(PRIVATE);
    expect(output).not.toContain(home);
  });

  test("reads the queue it is given, and says in one line what it cannot read", async () => {
    // The queue of the machine is there: only the file it is given is read.
    history(peaks.map((peak) => ({ at: NOW, peak })));
    const { code, output, errors } = await run(join(home, "none.db"));
    expect([code, output]).toEqual([1, ""]);
    expect(errors.trimEnd().split("\n")).toEqual([
      expect.stringContaining("the queue cannot be read"),
    ]);
    expect(errors).not.toContain(home);
  });
});
