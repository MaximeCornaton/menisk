import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { HAS_TERMINAL_TOOL, MAIN, TERMINAL_TOOL, TestMachine } from "./machine.ts";

const REPORTER = [process.execPath, join(import.meta.dir, "crash-reporter.ts")];
/** A command that prints how many crash reporters it was given, as "1 told". */
const TOLD = [...REPORTER, "told"];

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine([]);
});
afterEach(() => machine.stop());

/** The words of the command alone: a terminal prints its pid before them. */
async function toldUnderAReporter(...program: string[]): Promise<string | undefined> {
  const host = machine.start([...REPORTER, "under", ...program]);
  const [printed] = await Promise.all([new Response(host.stdout).text(), host.exited]);
  return /\d+ told/.exec(printed)?.[0];
}

// No program is made to crash here: each would leave a crash report on the Mac of whoever runs the tests.
describe.skipIf(process.platform !== "darwin")("the crash reporter of the program above", () => {
  test("is given to a command started without Menisk", async () => {
    expect(await toldUnderAReporter(...TOLD)).toBe("1 told");
  });

  test("is not given to a command of menisk run", async () => {
    expect(await toldUnderAReporter(MAIN, "run", "--", ...TOLD)).toBe("0 told");
  });

  test.skipIf(!HAS_TERMINAL_TOOL)("is not given to one at a terminal", async () => {
    const run = [MAIN, "run", "--", ...TOLD];
    expect(await toldUnderAReporter(...TERMINAL_TOOL, ...run)).toBe("0 told");
  });
});
