import { describe, expect, test } from "bun:test";
import { thisProcess } from "../../src/adapters/processes.ts";
import { runsInside } from "../../src/app/job-mark.ts";
import {
  JOB_VARIABLE,
  type JobMark,
  marked,
  markOf,
  RUN_VARIABLE,
} from "../../src/domain/job-mark.ts";
import type { JobHolders } from "../../src/domain/processes.ts";
import { GONE_COMMAND, GONE_RUN } from "../support.ts";

const NONE: JobMark = { run: undefined, id: undefined };

describe("the mark of the job a command runs in", () => {
  test.each<JobMark>([
    { run: { pid: 12, born: "boot:34" }, id: 7 },
    { ...NONE, id: 7 },
    { ...NONE, run: { pid: 12, born: "boot:34" } },
  ])("is read back as it was written", (mark) => {
    expect(markOf(marked({}, mark))).toEqual(mark);
  });

  test.each(["", "abc", "12@", "@34", "-1", "1.5"])("is none for %p in either variable", (text) => {
    expect(markOf({ [RUN_VARIABLE]: text, [JOB_VARIABLE]: text })).toEqual(NONE);
  });

  test("keeps the inherited part that it does not set", () => {
    const run = { pid: 12, born: "boot:34" };
    expect(markOf(marked(marked({}, { ...NONE, id: 7 }), { ...NONE, run }))).toEqual({
      run,
      id: 7,
    });
  });
});

describe("what carries a mark is inside a job", () => {
  const self = thisProcess();
  const rows = new Map<number, JobHolders>([
    [1, { ...self, command: null }],
    [2, { ...GONE_RUN, command: self }],
    [3, { ...GONE_RUN, command: GONE_COMMAND }],
  ]);
  const inside = (mark: JobMark) => runsInside(mark, (id) => rows.get(id));

  test.each<[string, JobMark, boolean]>([
    ["no mark", NONE, false],
    ["a run that lives", { ...NONE, run: self }, true],
    ["a run that is gone", { ...NONE, run: GONE_RUN }, false],
    // Its pid given again to another process: not the job.
    ["a pid given again", { ...NONE, run: { pid: self.pid, born: `${self.born}0` } }, false],
    ["a row whose run lives", { ...NONE, id: 1 }, true],
    ["a row whose command alone lives", { ...NONE, id: 2 }, true],
    ["a row that nothing holds, not swept yet", { ...NONE, id: 3 }, false],
    ["no such row", { ...NONE, id: 4 }, false],
  ])("for %s: %p", (_, mark, expected) => {
    expect(inside(mark)).toBe(expected);
  });

  test("the queue is not read when the run answers", () => {
    const read = () => {
      throw new Error("the queue was read");
    };
    expect(runsInside({ run: self, id: 1 }, read)).toBe(true);
  });
});
