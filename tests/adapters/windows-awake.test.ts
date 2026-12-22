import { expect, test } from "bun:test";
import { clockOf } from "../../src/adapters/clock.ts";
import { awakeReader } from "../../src/adapters/windows/awake.ts";
import { onWindows } from "../platform.ts";

const NO_FUNCTION = () => {
  throw new Error("no such module");
};

test("a system without the function does not fail: the clock falls back and says so", () => {
  const clock = clockOf(
    awakeReader(NO_FUNCTION),
    () => 5_000,
    () => 7,
  );
  expect(clock.now()).toEqual({ wall: 5_000, awake: null, local: 7 });
  expect(clock.unread).toContain("how long it has been awake");
});

test("the function is bound by the first reading, not by its load", () => {
  let bound = 0;
  const reader = awakeReader(() => {
    bound += 1;
    return NO_FUNCTION();
  });
  expect(bound).toBe(0);
  expect(reader).toThrow();
  expect(bound).toBe(1);
});

test("a reading is in milliseconds: units of 100 ns, a tenth of a thousandth", () => {
  const reader = awakeReader(() => (into) => {
    into[0] = 123_459_999n;
    return 1;
  });
  expect(reader()).toBe(12_345);
});

test("a call that fails is no answer", () => {
  expect(awakeReader(() => () => 0)).toThrow("does not tell");
});

test.skipIf(!onWindows)("the real clock goes forward", async () => {
  const read = awakeReader();
  const before = read();
  await Bun.sleep(50);
  expect(read() - before).toBeGreaterThanOrEqual(40);
});
