import { describe, expect, spyOn, test } from "bun:test";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { thisProcess } from "../../src/adapters/processes.ts";
import { system } from "../../src/adapters/system.ts";
import { runLives } from "../../src/app/job-mark.ts";
import { type JobMark, marked, markOf } from "../../src/domain/job-mark.ts";
import { JOB_VARIABLE, RUN_VARIABLE } from "../../src/domain/queue.ts";
import { GONE_RUN } from "../support.ts";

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

describe("the run a mark names", () => {
  const self = thisProcess();

  test.each<[string, JobMark, boolean]>([
    ["no mark", NONE, false],
    ["a run that lives", { ...NONE, run: self }, true],
    ["a run that is gone", { ...NONE, run: GONE_RUN }, false],
    // Its pid given again to another process: not the job.
    ["a pid given again", { ...NONE, run: { pid: self.pid, born: `${self.born}0` } }, false],
    ["a row alone, which the sweep judges", { ...NONE, id: 1 }, false],
  ])("lives for %s: %p", (_, mark, expected) => {
    expect(runLives(mark)).toBe(expected);
  });

  test("is no mark where the system does not describe processes", () => {
    const startOf = spyOn(system, "startOf").mockImplementation(() => {
      throw new NoAnswer("the processes cannot be read");
    });
    try {
      expect(runLives({ ...NONE, run: self })).toBe(false);
    } finally {
      startOf.mockRestore();
    }
  });
});
