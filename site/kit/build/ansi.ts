// One line of terminal text read into its cells: what a film draws. A pure function. It knows the orders of colour
// and weight only, and refuses any other. One code point takes one cell: wide letters are not held.

export interface Piece {
  /** The cell it starts at. */
  at: number;
  /** One code point each cell, no space. */
  text: string;
  /** What it is drawn as: `b` bold, `d` dim, `c32` the colour of order 32. Empty when plain. */
  classes: string[];
}

const ESCAPE = String.fromCharCode(27);
const ORDER = new RegExp(`(${ESCAPE}\\[[0-9;]*m)`);
const RESET = 0;
const BOLD = 1;
const DIM = 2;
const NORMAL_WEIGHT = 22;
const NO_COLOUR = 39;
const isColour = (code: number) => (code >= 30 && code <= 37) || (code >= 90 && code <= 97);

/** What stands in one cell alone: a sign or a block, which a font may draw with another width than a letter. */
const ALONE = /[^ -~]/;

interface Look {
  bold: boolean;
  dim: boolean;
  colour: number | undefined;
}
const PLAIN: Look = { bold: false, dim: false, colour: undefined };

function ordered(look: Look, code: number): Look {
  if (code === RESET) return PLAIN;
  if (code === BOLD) return { ...look, bold: true };
  if (code === DIM) return { ...look, dim: true };
  if (code === NORMAL_WEIGHT) return { ...look, bold: false, dim: false };
  if (code === NO_COLOUR) return { ...look, colour: undefined };
  if (isColour(code)) return { ...look, colour: code };
  throw new Error(`an order of the terminal that is not drawn: ${code}`);
}

const classesOf = ({ bold, dim, colour }: Look): string[] => [
  ...(bold ? ["b"] : []),
  ...(dim ? ["d"] : []),
  ...(colour === undefined ? [] : [`c${colour}`]),
];

/** The words of a line, each at its cell: a space parts them, and a sign or a block is a piece of its own. */
export function piecesOf(line: string): Piece[] {
  const pieces: Piece[] = [];
  let look = PLAIN;
  let at = 0;
  for (const part of line.split(ORDER)) {
    if (ORDER.test(part)) {
      const codes = part.slice(2, -1).split(";");
      for (const code of codes) look = ordered(look, Number(code));
      continue;
    }
    let word: Piece | undefined;
    for (const letter of part) {
      if (letter === " ") word = undefined;
      else if (ALONE.test(letter)) {
        pieces.push({ at, text: letter, classes: classesOf(look) });
        word = undefined;
      } else if (word) word.text += letter;
      else {
        word = { at, text: letter, classes: classesOf(look) };
        pieces.push(word);
      }
      at++;
    }
  }
  return pieces;
}
