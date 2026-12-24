import { describe, expect, test } from "bun:test";
import { thisProcess } from "../../src/adapters/processes.ts";
import { marked, markedBeside, runsInside } from "../../src/app/job-mark.ts";
import { JOB_VARIABLE, type JobMark, markOf, markText } from "../../src/domain/job-mark.ts";
import { GONE_RUN } from "../support.ts";

const RUNNING = [{ id: 7 }];

describe("the mark of the job a command runs in", () => {
  test.each<JobMark>([{ id: 7 }, { run: { pid: 12, born: "boot:34" } }])(
    "is read back as it was written",
    (mark) => {
      expect(markOf(markText(mark))).toEqual(mark);
    },
  );

  test.each([undefined, "", "abc", "12@", "@34", "-1", "1.5"])("is none for %p", (text) => {
    expect(markOf(text)).toBeUndefined();
  });

  test("puts what carries it inside a job that runs, and no other", () => {
    const self = thisProcess();
    const cases: [JobMark | undefined, boolean][] = [
      [undefined, false],
      [{ id: 7 }, true],
      [{ id: 8 }, false],
      [{ run: self }, true],
      [{ run: GONE_RUN }, false],
      // Its pid given again to another process: not the job.
      [{ run: { pid: self.pid, born: `${self.born}0` } }, false],
    ];
    expect(cases.map(([mark]) => [mark, runsInside(mark, RUNNING)])).toEqual(cases);
  });

  test("of a command beside the queue names this process, over the one it inherited", () => {
    const env = markedBeside(marked({}, { id: 7 }));
    expect(markOf(env[JOB_VARIABLE])).toEqual({ run: thisProcess() });
  });
});
