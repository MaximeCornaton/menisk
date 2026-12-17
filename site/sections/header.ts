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
 * At the foot of the page, the last section is read to its end.
 */
function follow(): void {
  find("top").classList.toggle("moved", scrollY > 20);
  const line = innerHeight * READING;
  const atTheEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  const links = [...find("nav").querySelectorAll("a")];
  links.forEach((link, index) => {
    const section = document.getElementById(link.hash.slice(1));
    if (!section) return;
    const { top, height } = section.getBoundingClientRect();
    const inside = line >= top && line < top + height;
    const last = index === links.length - 1;
    const read = atTheEnd ? (last ? 1 : 0) : inside ? (line - top) / height : 0;
    link.style.setProperty("--read", read.toFixed(3));
    link.toggleAttribute("aria-current", read > 0);
  });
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
