// An alert of GitHub, a quote that starts with `[!NOTE]` on its own line, drawn as a box with its kind.
import { TONES } from "../../tones.ts";
import { opened } from "../blocks.ts";
import type { Pass } from "./run.ts";

const ALERT = /^\s*<p>\[!([A-Z]+)\](?:\n|(?=<\/p>))/;
const EMPTY = /<p><\/p>\n/;

export const callout: Pass = {
  entersDetails: false,
  run: (blocks, { tones }) =>
    blocks.map((block) => {
      if (!block.startsWith("<blockquote>")) return block;
      const [, inside] = opened(block);
      const written = inside.match(ALERT)?.[1]?.toLowerCase();
      const tone = TONES.find((one) => one === written);
      if (!tone) return block;
      const text = inside.replace(ALERT, "\n<p>").replace(EMPTY, "");
      return `<div class="callout ${tone}">\n<p class="callout-title">${tones[tone]}</p>${text}</div>\n`;
    }),
  // GitHub draws an alert in a `details` as a plain quote: the mark left there is refused with the others.
  refuses: (html) => {
    const prose = new HTMLRewriter()
      .on("code", { element: (code) => void code.setInnerContent("") })
      .transform(html);
    return prose.includes("[!") ? "a `[!` is no alert there" : undefined;
  },
};
