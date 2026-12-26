import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { MAIN, TestMachine } from "./machine.ts";

const REPORTER = [process.execPath, join(import.meta.dir, "crash-reporter.ts")];
/** A command that prints how many crash reporters it was given. */
const TOLD = [...REPORTER, "told"];

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine([]);
});
afterEach(() => machine.stop());

async function printedUnderAReporter(...program: string[]): Promise<string> {
  const host = machine.start([...REPORTER, "under", ...program]);
  const [printed] = await Promise.all([new Response(host.stdout).text(), host.exited]);
  return printed.trim();
}

// No program is made to crash here: each would leave a crash report on the Mac of whoever runs the tests.
describe.skipIf(process.platform !== "darwin")("the crash reporter of the program above", () => {
  test("is given to a command started without Menisk", async () => {
    expect(await printedUnderAReporter(...TOLD)).toBe("1");
  });

  test("is not given to a command of menisk run", async () => {
    expect(await printedUnderAReporter(MAIN, "run", "--", ...TOLD)).toBe("0");
  });
});
