import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ANNEX_TABLES } from "../../src/adapters/queue/queue-schema.ts";
import { openQueue } from "../../src/adapters/queue/queue-store.ts";
import { HISTORY_LIFE } from "../../src/domain/history.ts";
import { PASS_LIFE } from "../../src/domain/pass-life.ts";
import { recentWindow } from "../../src/domain/retention.ts";
import type { Remembered, StoredQueue } from "../../src/domain/stored-queue.ts";
import { DAY, HOUR } from "../../src/domain/units.ts";
import { EVER, inAct, ORIGIN, remembered, simulatedProcess } from "../support.ts";

/** What a clock that is wrong does to what is kept: the stores are given the `now` of each write and read. */
const NOW = ORIGIN.wall;
const WRONG = 400 * DAY;
const ROWS = 100;

let folder: string;
let path: string;
let store: StoredQueue;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-"));
  path = join(folder, "queue.db");
  store = openQueue(path, simulatedProcess());
});

afterEach(() => {
  store.close();
  rmSync(folder, { recursive: true });
});

const write = (at: number, given: Partial<Remembered> = {}) =>
  inAct(store, () => store.history.remember(remembered(given), at));

/** `count` rows, one a second, the last of them at `end`. */
function fill(count: number, end = NOW) {
  for (let row = count - 1; row >= 0; row--) write(end - row * 1000);
}

/**
 * Rows stamped as no run of writes can leave them, since each write removes some: put in the file itself, as passes
 * of the command of `remembered`, each with its run time when one is given.
 */
function seed(stamps: readonly number[], runs: readonly number[] = []) {
  write(NOW);
  const file = new Database(path);
  file.run("delete from history");
  const add = file.query(
    `insert into history (at, task, class, lane, outcome, waited, ran, estimate)
     values (?, ?, 'tests', 'small', 'passed', 0, ?, 0)`,
  );
  const { task } = remembered();
  for (const [row, at] of stamps.entries()) add.run(at, task.text, runs[row] ?? null);
  file.close();
}

/** Read from the file itself: what is stored, whatever any reader would take of it. */
function stored<Row>(sql: string): Row[] {
  const file = new Database(path, { readonly: true });
  const rows = file.query<Row, []>(sql).all();
  file.close();
  return rows;
}
const kept = () => stored<{ at: number }>("select at from history order by at").map(({ at }) => at);
const rowsOf = (table: string) =>
  stored<{ rows: number }>(`select count(*) as rows from ${table}`)[0]?.rows;

const readAt = (now: number) =>
  inAct(store, () => store.history.finishedIn(recentWindow(HISTORY_LIFE, now)));
const stepsAt = (now: number) =>
  inAct(store, () => store.history.finishedSteps(recentWindow(HOUR, now), ROWS)).get(100) ?? [];

describe("history under a wrong clock", () => {
  test("a write destroys two rows at most for the one it writes, far ahead", () => {
    fill(ROWS);
    for (let row = 0; row < ROWS / 2; row++) write(NOW + WRONG);
    expect(rowsOf("history")).toBe(ROWS / 2);
    // The fifty oldest real rows are the ones lost: every other is still read.
    expect(readAt(NOW)).toHaveLength(0);
    expect(kept().filter((at) => at <= NOW)).toHaveLength(0);
  });

  test("and far behind, where every real row is dated ahead", () => {
    fill(ROWS);
    write(NOW - WRONG);
    expect(rowsOf("history")).toBe(ROWS - 1);
  });

  test("a row dated ahead is read by no window and by no step, not even by a millisecond", () => {
    write(NOW - 1, { class: "real" });
    write(NOW + 1, { class: "ahead" });
    expect(readAt(NOW).map((row) => row.class)).toEqual(["real"]);
    expect(stepsAt(NOW).map((step) => step.class)).toEqual(["real"]);
    expect(inAct(store, () => store.history.finishedIn(EVER))).toHaveLength(2);
  });

  test("a session has no step older than its window, written after the clock was set back", () => {
    for (const ago of [3, 2, 1]) write(NOW - ago);
    // The write of a clock two hours behind removes two of the rows it takes to be ahead, and leaves one.
    write(NOW - 2 * HOUR);
    expect(stepsAt(NOW).map((step) => step.at)).toEqual([NOW - 1]);
  });

  test("the usual run of a command is told by the runs that are read, and by no other", () => {
    // Whichever of the two that are not read were taken, the median would be another.
    seed([NOW - HISTORY_LIFE, NOW + WRONG, NOW - 1], [1, 3, 5]);
    write(NOW, { outcome: "kept", ran: null, peak: null });
    expect(readAt(NOW).find((row) => row.outcome === "kept")?.ran).toEqual({
      wall: 5,
      awake: null,
    });
  });

  test("a row as old as the life of the history is read no more, and the next write removes it", () => {
    write(NOW - HISTORY_LIFE);
    write(NOW - HISTORY_LIFE + 1);
    expect(readAt(NOW)).toHaveLength(1);
    write(NOW);
    expect(kept()).toEqual([NOW - HISTORY_LIFE + 1, NOW]);
  });
});

describe("what a write removes", () => {
  test("a backlog shrinks: two leave for the one that arrives", () => {
    fill(ROWS);
    const later = NOW + HISTORY_LIFE + DAY;
    for (let row = 1; row <= 10; row++) {
      write(later + row);
      expect(rowsOf("history")).toBe(ROWS - row);
    }
  });

  test("the expired rows first, the oldest of them first, then those dated ahead", () => {
    const [oldest, older, old] = [NOW - 9 * DAY, NOW - 8 * DAY - 1, NOW - 8 * DAY];
    const [ahead, further] = [NOW + DAY, NOW + 2 * DAY];
    seed([further, old, ahead, oldest, older]);
    write(NOW);
    expect(kept()).toEqual([old, NOW, ahead, further]);
    write(NOW);
    expect(kept()).toEqual([NOW, NOW, further]);
  });

  test("a row dated ahead at the lowest id keeps no annex row for ever", () => {
    const annexed = {
      strain: { above: 1, pressureAtPeak: "warning" },
      pressureAtStart: "warning",
      processor: 1,
    } as const;
    write(NOW + WRONG, annexed);
    for (let at = NOW; at < NOW + HISTORY_LIFE + 3 * DAY; at += 6 * HOUR) write(at, annexed);
    const history = rowsOf("history");
    expect(kept().filter((at) => at >= NOW + WRONG)).toEqual([]);
    for (const { table } of ANNEX_TABLES) expect(rowsOf(table), table).toBe(history);
  });
});

describe("a pass under a wrong clock", () => {
  const save = (content: string, at: number) =>
    inAct(store, () => store.passes.savePass(content, at));
  const passed = (content: string, now: number) =>
    inAct(store, () => store.passes.hasPassed(content, now));

  test("one dated ahead answers nothing, and leaves at the next write", () => {
    save("ahead", NOW + WRONG);
    expect(passed("ahead", NOW)).toBe(false);
    save("real", NOW);
    expect(rowsOf("pass")).toBe(1);
  });

  test("a write removes the passes older than the life of a pass, and no younger one", () => {
    save("old", NOW - PASS_LIFE);
    save("young", NOW - PASS_LIFE + 1);
    save("new", NOW);
    expect(stored<{ content: string }>("select content from pass order by at")).toEqual([
      { content: "young" },
      { content: "new" },
    ]);
  });

  test("a write removes two passes at most", () => {
    for (let pass = 0; pass < 10; pass++) save(`content ${pass}`, NOW + pass);
    save("ahead", NOW + WRONG);
    expect(rowsOf("pass")).toBe(9);
    save("real", NOW + PASS_LIFE + DAY);
    expect(rowsOf("pass")).toBe(8);
  });
});
