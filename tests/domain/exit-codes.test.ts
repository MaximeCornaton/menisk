import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HOOK_EXIT_CODES } from "../../src/cli/hook.ts";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";

test("the codes are the ones a shell gives, each once", () => {
  expect(EXIT_CODES).toEqual({
    passed: 0,
    catchAll: 1,
    forThePerson: 2,
    tooLong: 124,
    runaway: 137,
    stopped: 143,
  });
  const numbers = Object.values(EXIT_CODES);
  expect(new Set(numbers).size).toBe(numbers.length);
});

// The files where the program ends: `menisk run` and its end, the update, and the hook, whose codes are those of the
// protocol of the agents. None writes a number of its own: a literal in a return, a `code:`, an exit, or a constant
// that is worth one of the codes of the two tables. A code is a member of `EXIT_CODES` or of `HOOK_EXIT_CODES`.
const ENDS = [
  "src/app/run-job.ts",
  "src/cli/main.ts",
  "src/cli/run.ts",
  "src/cli/update.ts",
  "src/cli/hook.ts",
];
const CODES = new Set<number>([...Object.values(EXIT_CODES), ...Object.values(HOOK_EXIT_CODES)]);
const LITERAL = /return +\d|code: \d|exit\(\d|exitCode = \d/;
const NAMED_NUMBER = /\bconst +\w+(?: *: *\w+)? *= *(\d[\d_]*) *;/g;

test.each(ENDS)("%s writes no exit code outside the tables", (file) => {
  const source = readFileSync(join(import.meta.dir, "..", "..", file), "utf8");
  expect(source).not.toMatch(LITERAL);
  const named = [...source.matchAll(NAMED_NUMBER)].map(([, digits]) =>
    Number(digits?.replaceAll("_", "")),
  );
  expect(named.filter((number) => CODES.has(number))).toEqual([]);
});
