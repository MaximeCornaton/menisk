import { find, make, readingLine, whenScrolled } from "../dom.ts";
import { type Entry, menu } from "../menu.ts";
import type { Words } from "../text/words.ts";

/** One link for every entry of the menu. */
export function linksTo(entries: Entry[]): HTMLElement[] {
  return entries.map(({ name, href, reads }) => {
    const link = make("a", name);
    link.setAttribute("href", href);
    link.dataset.reads = reads;
    return link;
  });
}

/** The way to the folder that holds the home page: the docs pages say it, the home page is there. */
export const homeOf = () => document.body.dataset.home ?? "";

export function showHeader(words: Words): void {
  const links = linksTo(menu(words, homeOf()));
  // What every reader comes for: the last link is a button.
  links.at(-1)?.classList.add("act");
  find("nav").replaceChildren(...links);
  follow();
}

/**
 * The link of the part being read is underlined as far as the reader has gone in it; the others are not. A part
 * that is not on this page (the sections on a docs page, the docs on the home page) is not read.
 */
function follow(): void {
  find("top").classList.toggle("moved", scrollY > 20);
  const line = readingLine();
  // The button is not a place in the reading: it keeps its own look wherever the reader is.
  const links = [...find("nav").querySelectorAll<HTMLAnchorElement>("a:not(.act)")];
  for (const link of links) {
    const part = document.getElementById(link.dataset.reads ?? "");
    if (!part) continue;
    const { top, height } = part.getBoundingClientRect();
    const inside = line >= top && line < top + height;
    const read = inside ? (line - top) / height : 0;
    link.style.setProperty("--read", read.toFixed(3));
    link.toggleAttribute("aria-current", read > 0);
  }
}

whenScrolled(follow);
