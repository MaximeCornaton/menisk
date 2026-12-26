// What a page of text draws of its own is what a pass makes of a shape of plain Markdown: a chain of pure functions
// over the blocks of a part (blocks.ts). Each pass refuses what it should have rewritten and left.
import type { Tone } from "../../tones.ts";
import { blocks, opened } from "../blocks.ts";

/** The words a pass writes, in the language of the page. */
export interface PassWords {
  tones: Record<Tone, string>;
}

export interface Pass {
  /** The blocks of a part, those the pass fires on rewritten. */
  run(blocks: readonly string[], words: PassWords): string[];
  /** What is wrong with the HTML it left; nothing when all is as meant. */
  refuses(html: string): string | undefined;
  /** Whether it fires inside a `details` too. */
  entersDetails: boolean;
}

const DETAILS = /^<details[\s>]/;

function applied(pass: Pass, html: string, words: PassWords): string {
  const inside = blocks(html).map((block) => {
    if (!pass.entersDetails || !DETAILS.test(block)) return block;
    const [open, held, close] = opened(block);
    return `${open}${applied(pass, held, words)}${close}`;
  });
  return pass.run(inside, words).join("");
}

/** A part of a page after every pass, in the order given. */
export function passed(html: string, passes: readonly Pass[], words: PassWords): string {
  const done = passes.reduce((current, pass) => applied(pass, current, words), html);
  for (const pass of passes) {
    const wrong = pass.refuses(done);
    if (wrong) throw new Error(wrong);
  }
  return done;
}
