// One line of terminal text read into its cells: what a film draws. A pure function. It knows the orders of weight
// and of the colours that film.css draws, and refuses any other order and any other control character. One code
// point takes one cell: wide letters are not held.

export interface Piece {
  /** The cell it starts at. */
  at: number;
  /** One code point each cell, no space. */
  text: string;
  /** What it is drawn as: `b` bold, `d` dim, `c32` the colour of order 32. Empty when plain. */
  classes: string[];
  /** A sign or a block, which stands in its cell alone: a font may draw it with another width than a letter. */
  alone: boolean;
}

/** The colours that are drawn: film.css has a rule for each and for no other, which a test holds. */
export const COLOURS: readonly number[] = [31, 32, 33, 34, 35, 36, 94, 95];

// An order of colour or weight is written in the program's src/cli/terminal/escapes.ts too: the kit imports nothing
// outside itself, so it is written here again.
const ESCAPE = String.fromCharCode(27);
const ORDER = new RegExp(`(${ESCAPE}\\[[0-9;]*m)`);
const RESET = 0;
const BOLD = 1;
const DIM = 2;
const NORMAL_WEIGHT = 22;
const NO_COLOUR = 39;
const CONTROL = /\p{Cc}/u;
/** What is neither a letter, a figure nor a mark of ASCII. */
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
  if (COLOURS.includes(code)) return { ...look, colour: code };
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
    if (CONTROL.test(part))
      throw new Error(`a control character that is not drawn: ${JSON.stringify(part)}`);
    let word: Piece | undefined;
    for (const letter of part) {
      if (letter === " ") word = undefined;
      else if (ALONE.test(letter)) {
        pieces.push({ at, text: letter, classes: classesOf(look), alone: true });
        word = undefined;
      } else if (word) word.text += letter;
      else {
        word = { at, text: letter, classes: classesOf(look), alone: false };
        pieces.push(word);
      }
      at++;
    }
  }
  return pieces;
}
