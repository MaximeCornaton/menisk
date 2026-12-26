import { expect, test } from "bun:test";
import { join } from "node:path";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";

const PROGRAM = join(import.meta.dir, "ends-within.ts");

test.each([
  ["with nothing more to do does not wait for its bound", "idle"],
  ["that something holds ends at its bound, counted from its status", "held"],
])("a process %s, and has the status it was given", async (_what, how) => {
  const child = Bun.spawn([process.execPath, PROGRAM, how]);
  expect(await child.exited).toBe(EXIT_CODES.tooLong);
});
