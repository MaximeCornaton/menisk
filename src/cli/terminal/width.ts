/**
 * Cells on a screen. A letter you see is a grapheme (an emoji with its joiners, a flag, a letter and its
 * accents) and takes one cell, two when it is wide (East Asian Wide and Fullwidth, emoji), none when it
 * combines. Never cut inside a grapheme.
 */
const SEGMENTS = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
const MARKS = /^[\p{Mn}\p{Me}\p{Cf}]+$/u;

/** East Asian Wide and Fullwidth blocks, as listed by Unicode. */
const WIDE: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f],
  [0x2e80, 0x303e],
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4cf],
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x20000, 0x3fffd],
];

/** The graphemes of a text, each with the cells it takes. */
export function letters(shown: string): { letter: string; cells: number }[] {
  return [...SEGMENTS.segment(shown)].map(({ segment }) => {
    if (MARKS.test(segment)) return { letter: segment, cells: 0 };
    const first = segment.codePointAt(0) ?? 0;
    const wide =
      (first > 0xff && EMOJI.test(segment)) ||
      WIDE.some(([from, to]) => first >= from && first <= to);
    return { letter: segment, cells: wide ? 2 : 1 };
  });
}

export const cells = (shown: string): number =>
  letters(shown).reduce((sum, { cells: one }) => sum + one, 0);

/** The first `room` cells of a text, and the last `room` cells of it. */
export function head(shown: string, room: number): string {
  let used = 0;
  let out = "";
  for (const { letter, cells: one } of letters(shown)) {
    if (used + one > room) break;
    used += one;
    out += letter;
  }
  return out;
}

export function tail(shown: string, room: number): string {
  let used = 0;
  let out = "";
  for (const { letter, cells: one } of letters(shown).reverse()) {
    if (used + one > room) break;
    used += one;
    out = letter + out;
  }
  return out;
}
