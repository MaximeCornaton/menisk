import type { Words } from "./text/words.ts";

/** One entry of the menu: what it says, where it goes, and the element whose reading it follows. */
export interface Entry {
  name: string;
  href: string;
  reads: string;
}

/**
 * The menu of the page and of the footer: each section of the home page, then the docs, the last entry being the
 * call to act. `home` is the way from the page to the folder that holds the home page and /docs/.
 */
export function menu(words: Words, home: string): Entry[] {
  const sections = Object.entries(words.nav).map(([id, name]) => ({
    name,
    href: `${home}#${id}`,
    reads: id,
  }));
  const docs = { name: words.docs.nav, href: `${home}docs/`, reads: "docs-text" };
  return [...sections.slice(0, -1), docs, ...sections.slice(-1)];
}
