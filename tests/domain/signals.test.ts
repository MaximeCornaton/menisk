import { expect, test } from "bun:test";
import { ENDING_SIGNALS, exitCodeOf } from "../../src/domain/signals.ts";

test("a program that ended by a signal has the status a shell tells: 128 and its number", () => {
  expect(ENDING_SIGNALS.map((signal) => [signal, exitCodeOf(signal)])).toEqual([
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129],
  ]);
});

test("a command killed has the status 137, and the signal that cannot be caught is not one that asks to end", () => {
  expect(exitCodeOf("SIGKILL")).toBe(137);
  expect(ENDING_SIGNALS).not.toContain("SIGKILL");
});
