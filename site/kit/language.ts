// The language of a site is said by its address: a folder named after it in front of the pages (/fr/docs/), so that a
// link is shared in one language. The build of the site writes those folders (head.ts) and its pages read them.
import type { Store } from "./kept.ts";

/** The folder of a language in front of a page; nothing for a page that stands in no language folder. */
export const languageFolder = (language: string) => (language ? `${language}/` : "");

export interface Spoken<Language extends string> {
  /** The languages of the site, in the order they are offered. */
  codes: readonly Language[];
  /** The language of a reader who asks for none of them. */
  defaultLanguage: Language;
  store: Store;
  /** The part of an address that leads to the home page: the folders of the page itself taken off. */
  homeOf: (path: string) => string;
}

/** What a page of a site knows of its language. */
export function languagesOf<Language extends string>(site: Spoken<Language>) {
  const { codes, defaultLanguage, store, homeOf } = site;
  /** The language folder a way to the home page ends with. */
  const folder = new RegExp(`/(${codes.join("|")})/?$`);
  const known = (value: unknown) => codes.find((code) => code === value);

  /** The language an address asks for, if it asks for one. */
  const languageOf = (path: string) => known(homeOf(path).match(folder)?.[1]);

  /** The same address in another language: its folder in front of the page, or alone for the home page. */
  function addressIn(path: string, language: Language): string {
    const home = homeOf(path);
    if (!home.endsWith("/")) return path;
    return `${home.replace(folder, "/")}${languageFolder(language)}${path.slice(home.length)}`;
  }

  /** The reader's choice of language: kept for the next visit, and said by the address, which can be shared. */
  function settle(language: Language): void {
    store.keep("language", language);
    const address = addressIn(location.pathname, language) + location.hash;
    if (address !== location.pathname + location.hash)
      history.replaceState(history.state, "", address);
  }

  /** The language a page opens in: the one its address asks for, else the reader's choice, else the browser's. */
  const first = (): Language =>
    languageOf(location.pathname) ??
    known(store.kept("language")) ??
    codes.find((code) => navigator.language.startsWith(code)) ??
    defaultLanguage;

  return { languageOf, addressIn, settle, first };
}
