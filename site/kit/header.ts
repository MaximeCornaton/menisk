import { find, isPlainClick, make, markCurrent, moveTo, readingLine, whenScrolled } from "./dom.ts";
import { menu } from "./menu.ts";

/** The way to the folder that holds the home page: the docs pages say it, the home page is there. */
export const homeOf = () => document.body.dataset.home ?? "";

/** The reading menu, in `#nav` of the header `#top`: `nav` names each section of the home page by its id, `name` is
    what the menu is called. */
export function showHeader(nav: Record<string, string>, name: string): void {
  const links = menu(nav, homeOf()).map(({ name, href }) => {
    const link = make("a", name);
    link.setAttribute("href", href);
    return link;
  });
  // What every reader comes for: the last link is a button.
  links.at(-1)?.classList.add("act");
  const bar = find("nav");
  bar.setAttribute("aria-label", name);
  bar.replaceChildren(...links);
  askFollow();
  if (!homeOf()) backToTop();
}

/** The empty address is the one the page is at, without its hash: it follows the language and keeps the query. */
const THIS_PAGE = "";

/**
 * On the home page the brand takes the reader back to the top and the address stays the page's own: no #hero.
 * An old link that still carries #hero is cleaned the same way.
 */
function backToTop(): void {
  const clean = () => moveTo("replace", location.pathname, "");
  if (location.hash === "#hero") clean();
  for (const brand of document.querySelectorAll<HTMLAnchorElement>("a.brand")) {
    // In a new tab too, it is this page, in this language.
    brand.setAttribute("href", THIS_PAGE);
    brand.onclick = (event) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      // Smoothly or at once, as base.css says for the reader.
      scrollTo({ top: 0 });
      clean();
    };
  }
}

/**
 * The link of the section being read is underlined as far as the reader has gone in it; the others are not. The
 * sections are not on a docs page: nothing is read there.
 */
function follow(): void {
  find("top").classList.toggle("moved", scrollY > 20);
  const line = readingLine();
  // The button is not a place in the reading: it keeps its own look wherever the reader is.
  const links = [...find("nav").querySelectorAll<HTMLAnchorElement>("a:not(.act)")];
  for (const link of links) {
    const section = document.getElementById(link.hash.slice(1));
    if (!section) continue;
    const { top, height } = section.getBoundingClientRect();
    const inside = line >= top && line < top + height;
    const read = inside ? (line - top) / height : 0;
    link.style.setProperty("--read", read.toFixed(3));
    markCurrent(link, read > 0 ? "location" : undefined);
  }
}

const askFollow = whenScrolled(follow);
