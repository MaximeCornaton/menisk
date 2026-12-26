import { afterEach, beforeEach, expect, test } from "bun:test";
import { MAIN, TestMachine } from "./machine.ts";
import { NOT_GUARDED, UNREAD } from "./unread-ceiling-mark.ts";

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
  expect(errors).not.toContain(NOT_GUARDED);
});
