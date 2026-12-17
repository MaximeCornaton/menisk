import { expect, test } from "bun:test";
import { minutes, positive } from "../../src/cli/arguments.ts";

test.each(["0", "-1", "two", "Infinity"])("%s is not a positive number", (value) => {
  expect(() => positive("--cost", value)).toThrow("--cost takes a positive number");
});

test("a time limit is at most a day: a longer timer would end at once", () => {
  expect(minutes("--timeout", "1440")).toBe(1440);
  expect(() => minutes("--timeout", "1441")).toThrow("at most 1440 minutes, which is 24 hours");
});
