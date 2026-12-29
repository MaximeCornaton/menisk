/**
 * A line an agent reads, on stderr or in a hook answer: the units of the pipe, and no control character. Apart from
 * `terminal.ts`, which carries every renderer: the page of the site writes the same lines.
 */
import type { Inline } from "./blocks.ts";
import { type Context, cleanInline, inline } from "./values.ts";

const AGENT: Context = {
  columns: Number.POSITIVE_INFINITY,
  color: false,
  unicode: false,
  home: "",
  project: (folder) => folder,
};

export const forAgent = (text: string | Inline): string =>
  inline(cleanInline(typeof text === "string" ? [text] : text), "pipe", AGENT);

/** A line of the program's own: it names itself. */
export const ownLine = (text: string | Inline): string => `menisk: ${forAgent(text)}`;
