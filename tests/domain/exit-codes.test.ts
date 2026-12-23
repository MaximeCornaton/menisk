import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";

test("the codes are the ones a shell gives, each once", () => {
  expect(EXIT_CODES).toEqual({
    passed: 0,
    general: 1,
    forThePerson: 2,
    tooLong: 124,
    runaway: 137,
    stopped: 143,
  });
  const numbers = Object.values(EXIT_CODES);
  expect(new Set(numbers).size).toBe(numbers.length);
});

// A path that ends a run with no command to answer for it (the queue stayed busy) is too slow to run here: the guard
// is that no end of the program writes a code of its own.
test.each(["src/app/run-job.ts", "src/cli/main.ts", "src/cli/run.ts"])(
  "%s names no exit code outside the table",
  (file) => {
    const source = readFileSync(join(import.meta.dir, "..", "..", file), "utf8");
    expect(source).not.toMatch(/return +\d|code: \d|exit\(\d|exitCode = \d/);
  },
);
