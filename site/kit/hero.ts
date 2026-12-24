// The arrival of a hero: the words of its title, then each block under it, rise in one sequence (home.css, `.hero`).
import { animate, inSequence, type Running, riseOf } from "./arrival.ts";
import { make } from "./dom.ts";

/** Spaces a line may break on; a no-break space is not one of them. */
const BREAKS = /([ \t\n]+)/;

/** A word of the title, and each block after it, rises into place; the distance is the theme's. */
const RISE: Keyframe[] = [
  { opacity: 0, translate: "0 var(--word-rise)" },
  { opacity: 1, translate: "0 0" },
];

/** An element of the hero, and the line it stands on. */
interface Lined {
  element: HTMLElement;
  line: number;
}

/** A title, each of its words in a box of its own so that they can come in one after the other. */
export interface Title {
  nodes: Node[];
  words: Lined[];
  lines: number;
}

/** One part of the hero as it comes in: what moves, its place in the one sequence, and how it moves. */
export interface Riser {
  element: HTMLElement;
  order: number;
  keyframes: Keyframe[];
}

/** The title written by `parts`: a text is cut into its words, a new line at each `\n`; an element is one word. */
export function wordByWord(...parts: (string | HTMLElement)[]): Title {
  const words: Lined[] = [];
  let line = 0;
  const word = (element: HTMLElement) => {
    element.classList.add("word");
    words.push({ element, line });
    return element;
  };
  const nodes = parts.flatMap((part) =>
    typeof part !== "string"
      ? [word(part)]
      : part
          .split(BREAKS)
          .filter(Boolean)
          .map((piece) => {
            if (!BREAKS.test(piece)) return word(make("span", piece));
            if (piece.includes("\n")) line++;
            return document.createTextNode(piece);
          }),
  );
  return { nodes, words, lines: line + 1 };
}

/**
 * One sequence for the whole hero: the words of the title, then each block, on a line of its own. A part rises, unless
 * `own` gives it a way of coming in of its own.
 */
export function heroSequence(
  title: Title,
  blocks: HTMLElement[],
  own: ReadonlyMap<HTMLElement, Keyframe[]> = new Map(),
): Riser[] {
  const lined = blocks.map((element, index) => ({ element, line: title.lines + index }));
  return inSequence([...title.words, ...lined]).map(({ element, order }) => ({
    element,
    order,
    keyframes: own.get(element) ?? RISE,
  }));
}

/** Starts the sequence of a hero, until `signal` ends it. */
export const riseHero = (sequence: Riser[], signal: AbortSignal): Running[] =>
  sequence.map(({ element, order, keyframes }) =>
    animate(element, keyframes, riseOf(order), signal),
  );
