import { expect, test } from "bun:test";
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
    notExecutable: 126,
    notFound: 127,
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
    catchAll: 1,
    notExecutable: 126,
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
