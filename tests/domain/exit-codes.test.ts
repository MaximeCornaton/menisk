import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EXIT_CODES,
  GUARD_EXIT_CODES,
  HOOK_EXIT_CODES,
  SUCCESS_STATUS,
  succeeded,
} from "../../src/domain/exit-codes.ts";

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

test("the guard says the status of its command, and these ends of its own", () => {
  expect(GUARD_EXIT_CODES).toEqual({
    notAsked: 0,
    noGuard: 2,
    otherProtocol: 2,
    notFound: 127,
    wrapperGone: 143,
  });
});

test("the hook says 0 for a refusal and for nothing to say, and 1 for a failure of Menisk", () => {
  expect(HOOK_EXIT_CODES).toEqual({ nothingToSay: 0, answered: 0, nonBlockingError: 1 });
});

test("only 0 is a pass, and it is the pass of `menisk run` too", () => {
  expect(succeeded(SUCCESS_STATUS)).toBe(true);
  expect(EXIT_CODES.passed).toBe(SUCCESS_STATUS);
  for (const status of [1, 2, 124, 137, 143]) expect(succeeded(status)).toBe(false);
});

// The files where the program ends: `menisk run` and its end, the update, the other commands, the status, the live
// screen, the hook and the guard. This checks one thing: no line of these files returns, sets a `code:`, exits or sets
// `exitCode =` with a digit literal, in any function, exit or not. It does not see a named constant, a conditional between numbers,
// a `let`, or a number imported. The unit of exit outcomes (MENISK-EXIT-OUTCOMES-DESIGN.md) replaces it with a type.
const ENDS = [
  "src/app/run-job.ts",
  "src/cli/main.ts",
  "src/cli/run.ts",
  "src/cli/update.ts",
  "src/cli/commands.ts",
  "src/cli/status.ts",
  "src/cli/terminal/screen.ts",
  "src/cli/hook.ts",
  "src/cli/guard.ts",
  "src/adapters/posix/guard.ts",
];
const LITERAL = /return +\d|code: \d|exit\(\d|exitCode = \d/;

test.each(ENDS)("%s writes no number in the place of an exit code", (file) => {
  expect(readFileSync(join(import.meta.dir, "..", "..", file), "utf8")).not.toMatch(LITERAL);
});
