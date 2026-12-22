import { describe, expect, test } from "bun:test";
import { clip, fitted } from "../../src/cli/terminal/screen.ts";
import { cells } from "../../src/cli/terminal/width.ts";

const ESC = String.fromCharCode(27);
const strip = (text: string) => text.replaceAll(new RegExp(`${ESC}\\[[0-9;]*m`, "g"), "");

describe("clip", () => {
  test("leaves a line that fits as it is", () => {
    expect(clip(`${ESC}[1mshop${ESC}[22m`, 10)).toBe(`${ESC}[1mshop${ESC}[22m`);
  });

  test("cuts by cells, not by characters, and closes the colours it opened", () => {
    const cut = clip(`${ESC}[32m日本語のセッション${ESC}[39m`, 7);
    expect(cells(strip(cut))).toBeLessThanOrEqual(7);
    expect(cut.endsWith(`${ESC}[0m`)).toBe(true);
  });

  test("gives nothing for no room", () => {
    expect(strip(clip("abc", 0))).toBe("");
  });
});

describe("fitted", () => {
  const body = ["a", "b", "c", "d", "e"];
  const note = (hidden: number) => `${hidden} hidden`;

  test("keeps everything that fits, with the footer under a blank line", () => {
    expect(fitted(body, "q", 7, note)).toEqual([...body, "", "q"]);
  });

  test("cuts the end, says how many lines it hid, and keeps the footer", () => {
    const shown = fitted(body, "q", 6, note);
    expect(shown).toHaveLength(6);
    expect(shown.at(-1)).toBe("q");
    expect(shown).toContain("2 hidden");
  });

  test("never gives more lines than the window", () => {
    for (let rows = 0; rows < 10; rows++)
      expect(fitted(body, "q", rows, note).length).toBeLessThanOrEqual(rows);
  });
});
