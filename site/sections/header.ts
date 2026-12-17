import { find, make } from "../dom.ts";
import type { Words } from "../text/words.ts";

/** One link for every section of the page: a section without a name here does not exist. */
export function linksTo(sections: Words["nav"]): HTMLElement[] {
  return Object.entries(sections).map(([id, name]) => {
    const link = make("a", name);
    link.setAttribute("href", `#${id}`);
    return link;
  });
}

export function showHeader(words: Words): void {
  const links = linksTo(words.nav);
  // What every reader comes for: the last link is a button.
  links.at(-1)?.classList.add("act");
  find("nav").replaceChildren(...links);
  follow();
}

/** Where the reader reads: this far down the window. */
const READING = 0.4;

/**
 * The link of the section being read is underlined as far as the reader has gone in it; the others are not.
 */
function follow(): void {
  find("top").classList.toggle("moved", scrollY > 20);
  const line = innerHeight * READING;
  // The button is not a place in the reading: it keeps its own look wherever the reader is.
  const links = [...find("nav").querySelectorAll<HTMLAnchorElement>("a:not(.act)")];
  for (const link of links) {
    const section = document.getElementById(link.hash.slice(1));
    if (!section) continue;
    const { top, height } = section.getBoundingClientRect();
    const inside = line >= top && line < top + height;
    const read = inside ? (line - top) / height : 0;
    link.style.setProperty("--read", read.toFixed(3));
    link.toggleAttribute("aria-current", read > 0);
  }
}

/** At most one measure per frame, however fast the reader scrolls. */
let asked = false;
addEventListener(
  "scroll",
  () => {
    if (asked) return;
    asked = true;
    requestAnimationFrame(() => {
      asked = false;
      follow();
    });
  },
  { passive: true },
);
addEventListener("resize", follow);
