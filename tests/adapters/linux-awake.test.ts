import { expect, test } from "bun:test";
import { clockOf } from "../../src/adapters/clock.ts";
import { awakeReader } from "../../src/adapters/linux/awake.ts";

const NO_LIBRARY = () => {
  throw new Error("cannot open shared object file");
};

test("a system without a C library does not fail: the clock falls back and says so", () => {
  const clock = clockOf(
    awakeReader(NO_LIBRARY),
    () => 5_000,
    () => 7,
  );
  expect(clock.now()).toEqual({ wall: 5_000, awake: null, local: 7 });
  expect(clock.unread).toContain("C library");
});

test("a library is bound by the first reading, not by its load", () => {
  const tried: string[] = [];
  const reader = awakeReader((name) => {
    tried.push(name);
    return NO_LIBRARY();
  });
  expect(tried).toEqual([]);
  expect(reader).toThrow();
  expect(tried.length).toBeGreaterThan(1);
});

test("the next library is tried when one does not load, and a reading is in milliseconds", () => {
  const reader = awakeReader((name) => {
    if (name !== "libc.musl-x86_64.so.1") return NO_LIBRARY();
    return (_clock, into) => {
      into[0] = 12n;
      into[1] = 345_999_999n;
      return 0;
    };
  });
  expect(reader()).toBe(12_345);
});

test("a call that fails is no answer", () => {
  const reader = awakeReader(() => () => -1);
  expect(reader).toThrow("does not tell");
});
