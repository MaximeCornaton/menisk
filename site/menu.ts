import type { Words } from "./text/words.ts";

/** One entry of the menu: what it says and where it goes. */
export interface Entry {
  name: string;
  href: string;
}

/**
 * The menu of the page: one entry for each section of the home page, the last being the call to act. `home` is the
 * way from the page to the folder that holds the home page and /docs/.
 */
export function menu(words: Words, home: string): Entry[] {
  return Object.entries(words.nav).map(([id, name]) => ({ name, href: `${home}#${id}` }));
}

/** The docs are not a section of the page: they have a link in the footer and one where a reader needs them. */
export const docsLink = (words: Words, home: string): Entry => ({
  name: words.docs.link,
  href: `${home}docs/`,
});
