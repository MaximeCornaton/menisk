import { expect, test } from "bun:test";
import {
  NoAnswer,
  RefusedFact,
  Unsupported,
  Unusable,
  unlessNeverTold,
} from "../../src/adapters/no-answer.ts";

const reading = (error: Error) => () =>
  unlessNeverTold(() => {
    throw error;
  });

test("what is read is given as it is", () => {
  expect(unlessNeverTold(() => 0)).toBe(0);
});

test.each([
  new RefusedFact("refused"),
  new Unsupported("unknown to this system"),
  new Unusable("damaged"),
])("a fact that is never told is undefined: %p", (error) => {
  expect(reading(error)()).toBeUndefined();
});

test.each([new NoAnswer("not this time"), new Error("a fault of the program")])(
  "any other failure is thrown on: %p",
  (error) => {
    expect(reading(error)).toThrow(error);
  },
);
