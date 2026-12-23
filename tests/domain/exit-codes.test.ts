import { expect, test } from "bun:test";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";

test("the codes are the ones a shell gives, each once", () => {
  expect(EXIT_CODES).toEqual({
    passed: 0,
    lost: 1,
    refused: 2,
    tooLong: 124,
    runaway: 137,
    stopped: 143,
  });
  const numbers = Object.values(EXIT_CODES);
  expect(new Set(numbers).size).toBe(numbers.length);
});
