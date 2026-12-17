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
  find("nav").replaceChildren(...linksTo(words.nav));
}

addEventListener("scroll", () => find("top").classList.toggle("moved", scrollY > 20), {
  passive: true,
});
