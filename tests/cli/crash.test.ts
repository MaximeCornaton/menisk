import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { MAIN, TestMachine } from "./machine.ts";

const BUG = join(import.meta.dir, "machine-bug.ts");
/** The code of a command that crashed on a bug: not the `forThePerson` 2 of a message that tells the person. */
const CRASHED = 1;

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine();
});
afterEach(() => machine.stop());

test("a command that throws what no person is told of ends with the code of a crash, and its stack on stderr", async () => {
  const { output, errors, code } = await machine.result(
    machine.start([
      process.execPath,
      "--preload",
      BUG,
      "--no-env-file",
      MAIN,
      "run",
      "--",
      "/bin/true",
    ]),
  );
  expect([output, code]).toEqual(["", CRASHED]);
  expect(errors).toContain("a bug in the program");
  expect(errors).toContain("machine-bug.ts");
});
