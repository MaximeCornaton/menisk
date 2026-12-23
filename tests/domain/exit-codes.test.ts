import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HOOK_EXIT_CODES } from "../../src/cli/hook.ts";
import { EXIT_CODES, GUARD_EXIT_CODES } from "../../src/domain/exit-codes.ts";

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

// The files where the program ends, each by the codes of one table: `menisk run` and its end, the update, the other
// commands, the live screen, the hook (the codes of the protocol of the agents) and the guard. None writes a number of
// its own: a literal in a return, a `code:`, an exit, or a constant worth one of the codes of the tables is refused,
// whatever it counts. What this does not see: `let`, `as const`, a conditional between numbers, a number imported.
const ENDS = [
  "src/app/run-job.ts",
  "src/cli/main.ts",
  "src/cli/run.ts",
  "src/cli/update.ts",
  "src/cli/commands.ts",
  "src/cli/terminal/screen.ts",
  "src/cli/hook.ts",
  "src/cli/guard.ts",
  "src/adapters/posix/guard.ts",
];
// `status.ts` has numbers of its own that are worth a code (a count of lines), so only its literals are held.
const LITERALS_ONLY = ["src/cli/status.ts"];
const CODES = new Set<number>([
  ...Object.values(EXIT_CODES),
  ...Object.values(HOOK_EXIT_CODES),
  ...Object.values(GUARD_EXIT_CODES),
]);
const LITERAL = /return +\d|code: \d|exit\(\d|exitCode = \d/;
const NAMED_NUMBER = /\bconst +\w+(?: *: *\w+)? *= *(\d[\d_]*) *;/g;

test.each(LITERALS_ONLY)("%s returns no number written in place", (file) => {
  expect(readFileSync(join(import.meta.dir, "..", "..", file), "utf8")).not.toMatch(LITERAL);
});

test.each(ENDS)("%s writes no exit code outside the tables", (file) => {
  const source = readFileSync(join(import.meta.dir, "..", "..", file), "utf8");
  expect(source).not.toMatch(LITERAL);
  const named = [...source.matchAll(NAMED_NUMBER)].map(([, digits]) =>
    Number(digits?.replaceAll("_", "")),
  );
  expect(named.filter((number) => CODES.has(number))).toEqual([]);
});
