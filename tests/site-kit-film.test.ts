import { describe, expect, test } from "bun:test";
import { COLOURS, piecesOf } from "../site/kit/build/ansi.ts";
import { type Film, filmOf, filmSheet, filmTheme, typedFrames } from "../site/kit/build/film.ts";

// The maker of a film of a terminal: what a line of text becomes, and what the SVG holds.

const ESCAPE = String.fromCharCode(27);
const order = (code: string) => `${ESCAPE}[${code}m`;
const sheet = await filmSheet();
const theme = new Map([
  ["--text-code", "500 10px / 20px monospace"],
  ["--text-button", "700 15px / 1 sans-serif"],
  ["--space-2", "8px"],
  ["--space-3", "16px"],
  ["--round-2", "12px"],
  ["--ink", "light-dark(#111111, #eeeeee)"],
  ...[
    "--paper",
    "--line",
    "--soft",
    "--orange",
    "--runs",
    "--waits",
    "--violet",
    "--violet-shine",
    "--green-shine",
    "--pink",
    "--pink-shine",
  ].map((name): [string, string] => [name, "#222222"]),
]);
const film = (...texts: string[]): Film => ({
  columns: 20,
  frames: texts.map((text) => ({ text, ms: 500 })),
  title: "a title",
  note: "a note",
  label: 'a "label"',
  theme,
});

describe("a line of a terminal", () => {
  test("is its words and its signs, each at its cell, with what it is drawn as", () => {
    const line = `ab  ${order("1;32")}● c${order("0")} d`;
    expect(piecesOf(line)).toEqual([
      { at: 0, text: "ab", classes: [], alone: false },
      { at: 4, text: "●", classes: ["b", "c32"], alone: true },
      { at: 6, text: "c", classes: ["b", "c32"], alone: false },
      { at: 8, text: "d", classes: [], alone: false },
    ]);
  });

  test("is refused with an order that would not be drawn", () => {
    for (const code of ["44", "37", "90"])
      expect(() => piecesOf(`${order(code)}text`)).toThrow(`not drawn: ${code}`);
  });

  test("is refused with any other control character: it would make the file unreadable", () => {
    for (const other of [`${ESCAPE}[2K`, `${ESCAPE}[H`, `${ESCAPE}]8;;https://x${ESCAPE}\\`, "\t"])
      expect(() => piecesOf(`a${other}b`)).toThrow("control character");
  });

  test("has a rule of the sheet for each colour that is drawn, and no other", () => {
    const styled = Array.from(sheet.matchAll(/^\.c(\d+)\b/gm), ([, code]) => Number(code));
    expect(styled).toEqual([...COLOURS]);
  });
});

describe("the theme of a film", () => {
  test("is the page's, with the colours of its dark window over them", async () => {
    const names = await filmTheme(
      ":root { --ink: black; --line: gray } .terminal.dark { --ink: white }",
    );
    expect(names.get("--ink")).toBe("white");
    expect(names.get("--line")).toBe("gray");
    expect(names.has("--text-code")).toBe(true);
  });

  test("is refused without a dark window: the film would be drawn by day", async () => {
    await expect(filmTheme(":root { --ink: black }")).rejects.toThrow("the theme colours no");
  });
});

describe("a film", () => {
  test("is the same text for the same frames", () => {
    expect(filmOf(film("one", "two"), sheet)).toBe(filmOf(film("one", "two"), sheet));
  });

  test("writes once a word that stays, and moves only what changes", () => {
    const svg = filmOf(film("kept one", "kept two"), sheet);
    expect(svg.match(/>kept</g)).toHaveLength(1);
    expect(svg).toContain('<g class="moves f0 off">');
    expect(svg).toContain('<g class="moves f1">');
    expect(svg).toContain("@keyframes f1{0%{visibility:hidden}50%{visibility:visible}}");
    expect(svg).toContain("--length:1000ms");
  });

  test("places a word by its cell and stretches it to its cells", () => {
    expect(filmOf(film("  abc"), sheet)).toContain('x="28" y="62" textLength="18"');
  });

  test("draws the blocks of a bar, lighter by their shade", () => {
    const svg = filmOf(film("█░"), sheet);
    expect(svg).toContain('<rect x="16" y="54.5" width="6" height="15"/>');
    expect(svg).toContain('<rect class="shade1" x="22"');
  });

  test("takes the value of a name by day, and escapes its words", () => {
    const svg = filmOf(film("a<b"), sheet);
    expect(svg).toContain("--ink:#111111;");
    expect(svg).toContain(">a&lt;b<");
    expect(svg).toContain('aria-label="a &quot;label&quot;"');
  });

  test("refuses a theme that lacks a name its sheet reads", () => {
    const lacking = new Map([...theme].filter(([name]) => name !== "--waits"));
    expect(() => filmOf({ ...film("one"), theme: lacking }, sheet)).toThrow("--waits");
  });

  test("refuses no frame, and a line wider than its terminal", () => {
    expect(() => filmOf(film(), sheet)).toThrow("at least one frame");
    expect(() => filmOf(film("x".repeat(21)), sheet)).toThrow("wider than 20 cells");
  });

  test("types a command key by key, then waits before it runs", () => {
    expect(typedFrames("$ ", "ls", { keyMs: 10, enterMs: 90 })).toEqual([
      { text: "$ █", ms: 10 },
      { text: "$ l█", ms: 10 },
      { text: "$ ls█", ms: 90 },
    ]);
  });
});
