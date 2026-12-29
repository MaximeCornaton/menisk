import { describe, expect, test } from "bun:test";
import { aged, fullOf, modeNamed, offers } from "../../src/domain/mode.ts";

const stored = (mode: string) => ({ mode, chosenAt: 1_000 });

describe("the stored word", () => {
  test.each(["balanced", "full"] as const)("%s names a mode", (word) => {
    expect(modeNamed(word)).toBe(word);
  });

  // A newer menisk may keep a word this one does not know.
  test.each(["turbo", "", "FULL", "toString"])("%p names none", (word) => {
    expect(modeNamed(word)).toBeUndefined();
  });

  test("only a stored full counts as full, and none or an unknown one as balanced", () => {
    expect(fullOf(stored("full"), true)).toEqual({ name: "full", since: 1_000 });
    for (const choice of [undefined, stored("balanced"), stored("turbo")])
      expect(fullOf(choice, true)).toBeUndefined();
  });
});

describe("a system that kills rather than lend memory", () => {
  test("does not offer full, and a stored full never counts there", () => {
    expect([offers("full", false), offers("balanced", false), offers("full", true)]).toEqual([
      false,
      true,
      true,
    ]);
    expect(fullOf(stored("full"), false)).toBeUndefined();
  });
});

test("the age of a choice is never below zero, whatever the clock of the day did", () => {
  const full = { name: "full", since: 1_000 } as const;
  expect(aged(full, 4_000).age).toBe(3_000);
  expect(aged(full, 0).age).toBe(0);
});
