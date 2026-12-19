import { expect, test } from "bun:test";
import { forwardedBefore } from "../../src/domain/container.ts";

test("a TERM is not given before the stop, since the stop gives it", () => {
  expect(forwardedBefore("SIGTERM")).toBeUndefined();
});

test.each(["SIGINT", "SIGHUP"] as const)("%s is given before the stop", (signal) => {
  expect(forwardedBefore(signal)).toBe(signal);
});
