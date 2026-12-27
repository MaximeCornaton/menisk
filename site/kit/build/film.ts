// A film of a terminal as one SVG that plays and loops alone inside an <img>: CSS only, no script, and nothing
// loaded. Facade: `filmOf`, a pure function of its frames, its theme (made by `filmTheme`) and its sheet (film.css, read
// by `filmSheet`). Every word is placed by its cell and stretched to the cells it takes, so columns hold whatever the
// font of the reader. A word that stays is written once, whatever the number of frames that show it.

import { join } from "node:path";
import { namesOf, pairOf, rootOf, valueIn } from "../css.ts";
import { escaped } from "../html.ts";
import { DARK_WINDOW } from "../names.ts";
import { type Piece, piecesOf } from "./ansi.ts";

/** One picture of the film: lines of terminal text with their colours, and how long it is shown. */
export interface Frame {
  text: string;
  ms: number;
}

export interface Film {
  /** The width of the terminal, in cells. */
  columns: number;
  /** The last one is the still picture, shown to whoever asks for less movement. */
  frames: readonly Frame[];
  /** The bar of the window: its name, and what is said of it on the right. */
  title: string;
  note: string;
  /** What the picture says, for who cannot see it. */
  label: string;
  /** The names of the window (`filmTheme`). */
  theme: ReadonlyMap<string, string>;
}

export const filmSheet = (): Promise<string> => Bun.file(join(import.meta.dir, "film.css")).text();

/** The sizes and hues of every page of the family. */
const SIZES = join(import.meta.dir, "../scale.css");

/** The names of the window of a film, from `colours`, the text of the sheet that gives a site its colours. */
export async function filmTheme(colours: string): Promise<ReadonlyMap<string, string>> {
  const dark = namesOf(colours, DARK_WINDOW);
  if (dark.size === 0) throw new Error(`the theme colours no ${DARK_WINDOW}`);
  const sizes = await Bun.file(SIZES).text();
  return new Map([...rootOf(`${sizes}\n${colours}`), ...dark]);
}

/** The advance of a letter of a monospace font, in em. */
const ADVANCE = 0.6;
/** The part of its line that a block of a bar fills. */
const BLOCK_HEIGHT = 0.75;
const SHADES: Readonly<Record<string, number>> = { "█": 4, "▓": 3, "▒": 2, "░": 1 };
const SOLID = 4;
const DECIMALS = 3;
const FONT = /([\d.]+)px\s*\/\s*([\d.]+)px/;
const PIXELS = /^([\d.]+)px$/;
const CURSOR = "█";
/** The names the film gives a value itself: the length of its loop, and the keyframes of what moves. */
const LENGTH = "--length";
const FILM = "--film";
const OWN: readonly string[] = [LENGTH, FILM];

const rounded = (n: number) => Number(n.toFixed(DECIMALS));

/** The measures of the window, in the units of its drawing: all from the theme. */
function measuresOf(theme: ReadonlyMap<string, string>) {
  const font = FONT.exec(valueIn(theme, "--text-code"));
  const pixels = (name: string) => {
    const found = PIXELS.exec(valueIn(theme, name))?.[1];
    if (found === undefined) throw new Error(`${name} of the theme is not in pixels`);
    return Number(found);
  };
  if (!font) throw new Error("--text-code of the theme gives no size and line");
  const [, size = "", line = ""] = font;
  return {
    cell: Number(size) * ADVANCE,
    line: Number(line),
    padding: pixels("--space-3"),
    bar: Number(line) + 2 * pixels("--space-2"),
    round: pixels("--round-2"),
  };
}

/** The sheet with the values of the names it reads, by day where a name has two: the window is one, on any page. */
function styled(sheet: string, theme: ReadonlyMap<string, string>): string {
  const read = Array.from(sheet.matchAll(/var\((--[\w-]+)\)/g), ([, name = ""]) => name);
  const given = [...new Set(read)]
    .filter((name) => !OWN.includes(name))
    .sort()
    .map((name) => {
      const value = valueIn(theme, name);
      return `${name}:${pairOf(value)[0] ?? value}`;
    });
  const rules = sheet
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s*([{};:,])\s*/g, "$1")
    .trim();
  return `svg{${given.join(";")}}${rules}`;
}

type Measures = ReturnType<typeof measuresOf>;

const classed = (classes: readonly string[]) =>
  classes.length > 0 ? ` class="${classes.join(" ")}"` : "";

/** One piece of a row, as its element: a block is drawn, a sign is centred in its cell, a word fills its cells. */
function elementOf(
  { at, text, classes, alone }: Piece,
  row: number,
  { cell, line, padding, bar }: Measures,
) {
  const x = padding + at * cell;
  const middle = bar + padding + (row + 1 / 2) * line;
  const shade = SHADES[text];
  if (shade !== undefined) {
    const height = line * BLOCK_HEIGHT;
    const looks = shade === SOLID ? classes : [...classes, `shade${shade}`];
    return `<rect${classed(looks)} x="${rounded(x)}" y="${rounded(middle - height / 2)}" width="${rounded(cell)}" height="${rounded(height)}"/>`;
  }
  if (alone)
    return `<text${classed([...classes, "sign"])} x="${rounded(x + cell / 2)}" y="${rounded(middle)}">${escaped(text)}</text>`;
  return `<text${classed(classes)} x="${rounded(x)}" y="${rounded(middle)}" textLength="${rounded([...text].length * cell)}" lengthAdjust="spacingAndGlyphs">${escaped(text)}</text>`;
}

/** The keyframes of what is shown in the frames where `shown` says so: one stop at each change. */
function keyframes(
  name: string,
  shown: readonly boolean[],
  starts: readonly number[],
  total: number,
) {
  const stops = shown.flatMap((on, at) =>
    at > 0 && on === shown[at - 1]
      ? []
      : [`${rounded(((starts[at] ?? 0) / total) * 100)}%{visibility:${on ? "visible" : "hidden"}}`],
  );
  return `@keyframes ${name}{${stops.join("")}}.${name}{${FILM}:${name}}`;
}

/** The film as the text of an SVG file. The same film gives the same text, to the byte. */
export function filmOf(film: Film, sheet: string): string {
  const { columns, frames, title, note, label, theme } = film;
  if (frames.length === 0) throw new Error("a film has at least one frame");
  const measures = measuresOf(theme);
  const { cell, line, padding, bar, round } = measures;
  const rows = frames.map(({ text }) => text.split("\n"));
  const width = rounded(columns * cell + 2 * padding);
  const height = rounded(bar + Math.max(...rows.map((one) => one.length)) * line + 2 * padding);

  // Each element with the frames that show it.
  const elements = new Map<string, boolean[]>();
  for (const [at, lines] of rows.entries()) {
    for (const [row, text] of lines.entries()) {
      for (const piece of piecesOf(text)) {
        if (piece.at + [...piece.text].length > columns)
          throw new Error(`a line of frame ${at} is wider than ${columns} cells`);
        const element = elementOf(piece, row, measures);
        const shown = elements.get(element) ?? frames.map(() => false);
        shown[at] = true;
        elements.set(element, shown);
      }
    }
  }
  // Those shown by the same frames move as one.
  const groups = new Map<string, { shown: boolean[]; held: string[] }>();
  for (const [element, shown] of elements) {
    const key = shown.map(Number).join("");
    const group = groups.get(key) ?? { shown, held: [] };
    group.held.push(element);
    groups.set(key, group);
  }

  let total = 0;
  const starts = frames.map(({ ms }) => {
    total += ms;
    return total - ms;
  });
  const animations: string[] = [];
  const drawn = [...groups.values()].map(({ shown, held }) => {
    if (shown.every(Boolean)) return held.join("");
    const name = `f${animations.length}`;
    animations.push(keyframes(name, shown, starts, total));
    const still = shown.at(-1) ? "" : " off";
    return `<g class="moves ${name}${still}">${held.join("")}</g>`;
  });
  const titled = rounded(bar / 2);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escaped(label)}">`,
    `<style>${styled(sheet, theme)}svg{${LENGTH}:${total}ms}${animations.join("")}</style>`,
    `<rect class="window" x="0.5" y="0.5" width="${rounded(width - 1)}" height="${rounded(height - 1)}" rx="${round}"/>`,
    `<path class="rule" d="M0 ${rounded(bar)}H${width}"/>`,
    `<text class="title" x="${padding}" y="${titled}">${escaped(title)}</text>`,
    `<text class="note" x="${rounded(width - padding)}" y="${titled}">${escaped(note)}</text>`,
    ...drawn,
    "</svg>\n",
  ].join("\n");
}

/** A command typed key by key after `prompt`, under a cursor, then left `enterMs` before it runs. */
export function typedFrames(
  prompt: string,
  command: string,
  { keyMs, enterMs }: { keyMs: number; enterMs: number },
): Frame[] {
  const keys = [...command];
  return Array.from({ length: keys.length + 1 }, (_, typed) => ({
    text: `${prompt}${keys.slice(0, typed).join("")}${CURSOR}`,
    ms: typed === keys.length ? enterMs : keyMs,
  }));
}
