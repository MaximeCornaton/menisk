// A tight list where every item begins with its name, in bold and ending with a stop or a question mark, drawn as
// short facts (docs.css, `.facts`). Any other list stays as it is.
import { blocks, opened } from "../blocks.ts";
import type { Pass } from "./run.ts";

const FACT =
  /^<li><strong>((?:(?!<\/?strong>)[\s\S])+?)(?:\.|(?<=\?))<\/strong>\s+((?:(?!<p>)[\s\S])+)<\/li>\s*$/;
/** What says in the HTML which items are of a `ul`, for the refusal to look at those. */
const ITEM = "<!--item of a list-->";
const BOLD_START = new RegExp(`${ITEM}\\s*(?:<p>\\s*)?<strong>`);

function factsOf(list: string): string {
  const [, inside] = opened(list);
  const [, ...items] = blocks(inside);
  const facts = items.map((item) => item.match(FACT));
  if (facts.includes(null)) return list;
  const rows = facts.map((fact) => `<div><dt>${fact?.[1]}</dt><dd>${fact?.[2]}</dd></div>\n`);
  return `<dl class="facts">\n${rows.join("")}</dl>\n`;
}

export const facts: Pass = {
  entersDetails: true,
  run: (all) => all.map((block) => (block.startsWith("<ul>") ? factsOf(block) : block)),
  refuses: (html) => {
    const marked = new HTMLRewriter()
      .on("ul > li", { element: (item) => void item.prepend(ITEM, { html: true }) })
      .transform(html);
    return BOLD_START.test(marked)
      ? "a list left with an item that starts in bold: every name ends with `.` or `?` in a tight list"
      : undefined;
  },
};
