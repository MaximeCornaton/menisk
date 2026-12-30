import { describe, expect, test } from "bun:test";
import { isRecent, recentWindow } from "../../src/domain/retention.ts";
import { DAY } from "../../src/domain/units.ts";

const NOW = 1_800_000_000_000;

describe("a stamp is recent", () => {
  test("after the life of its kind has begun, and up to now included", () => {
    expect(isRecent(NOW, DAY, NOW)).toBe(true);
    expect(isRecent(NOW - DAY + 1, DAY, NOW)).toBe(true);
    expect(isRecent(NOW - DAY, DAY, NOW)).toBe(false);
  });

  test("never when it is dated ahead, by however little", () => {
    expect(isRecent(NOW + 1, DAY, NOW)).toBe(false);
    expect(isRecent(NOW + 400 * DAY, DAY, NOW)).toBe(false);
  });

  test("in the window that every reader takes", () => {
    expect(recentWindow(DAY, NOW)).toEqual({ since: NOW - DAY, until: NOW });
  });
});
