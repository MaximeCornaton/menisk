// A list where every item begins with its name, in bold and ending with a stop or a question mark: the one shape of
// Markdown that a pass draws with the names apart. A list of dots and a numbered one are drawn each by its own pass.
import { blocks, opened } from "../blocks.ts";
import type { Pass } from "./run.ts";

const NAMED =
  /^<li><strong>((?:(?!<\/?strong>)[\s\S])+?)(?:\.|(?<=\?))<\/strong>\s+((?:(?!<p>)[\s\S])+)<\/li>\s*$/;
/** What says in the HTML which items are of the list, for the refusal to look at those. */
const ITEM = "<!--item of a list-->";
const BOLD_START = new RegExp(`${ITEM}\\s*(?:<p>\\s*)?<strong>`);

/** The pass that draws each tight `list` of named items, and refuses one that is written otherwise. */
export function named(
  list: "ul" | "ol",
  draw: (items: readonly { name: string; text: string }[]) => string,
): Pass {
  function drawn(block: string): string {
    const [, inside] = opened(block);
    const [, ...items] = blocks(inside);
    const read = items.map((item) => {
      const [, name, text] = item.match(NAMED) ?? [];
      return name && text ? [{ name, text }] : [];
    });
    return read.every((item) => item.length > 0) ? draw(read.flat()) : block;
  }
  return {
    entersDetails: true,
    run: (all) => all.map((block) => (block.startsWith(`<${list}>`) ? drawn(block) : block)),
    refuses: (html) => {
      const marked = new HTMLRewriter()
        .on(`${list} > li`, { element: (item) => void item.prepend(ITEM, { html: true }) })
        .transform(html);
      return BOLD_START.test(marked)
        ? "a list left with an item that starts in bold: every name ends with `.` or `?` in a tight list"
        : undefined;
    },
  };
}
