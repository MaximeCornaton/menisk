import { expect, test } from "bun:test";
import { startProgram } from "../../src/adapters/start-program.ts";

test("a call that is wrong is a bug, thrown with its stack, and never the failure of a command", () => {
  expect(() => startProgram("/", [], {}, ["ignore", "ignore", "ignore"])).toThrow();
  const withNul = `a${String.fromCharCode(0)}b`;
  expect(() =>
    startProgram("/", ["/bin/echo", withNul], {}, ["ignore", "ignore", "ignore"]),
  ).toThrow();
});
