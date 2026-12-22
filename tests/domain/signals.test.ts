import { expect, test } from "bun:test";
import { ENDING_SIGNALS, exitCodeOf } from "../../src/domain/signals.ts";

test("a program that ended by a signal has the status a shell tells: 128 and its number", () => {
  expect(ENDING_SIGNALS.map((signal) => [signal, exitCodeOf(signal)])).toEqual([
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129],
  ]);
});
