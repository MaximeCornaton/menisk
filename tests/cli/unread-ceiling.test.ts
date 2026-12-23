import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { MAIN, TestMachine } from "./machine.ts";

const UNREAD = join(import.meta.dir, "unread-ceiling.ts");
const NOT_GUARDED =
  "the memory at which the machine kills could not be read: this run is not guarded";

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine();
});
afterEach(() => machine.stop());

const run = (...preload: string[]) =>
  machine.result(
    machine.start([
      process.execPath,
      ...preload.flatMap((file) => ["--preload", file]),
      "--no-env-file",
      MAIN,
      "run",
      "--",
      process.execPath,
      "--version",
    ]),
  );

test("a ceiling that cannot be read says the run is not guarded, and the command still runs and passes", async () => {
  const { errors, code } = await run(UNREAD);
  expect(code).toBe(0);
  expect(errors).toContain(NOT_GUARDED);
});

test("a ceiling that is read says nothing of the guard", async () => {
  const { errors, code } = await run();
  expect(code).toBe(0);
  expect(errors).not.toContain("not guarded");
});
