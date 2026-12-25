// The language of a site is said by its address: a folder named after it in front of the pages (/fr/docs/), so that a
// link is shared in one language. The build of the site writes those folders (head.ts) and its pages read them.
import { moveTo } from "./dom.ts";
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

/** What a switch of language asks of the languages of a site. */
export interface LanguageChoice<Language extends string> {
  codes: readonly Language[];
  /** The reader's choice of a language, kept. */
  settle: (language: Language) => void;
}

/** An address as the folder it serves: no `index.html`, and the slash a folder ends with. */
const asFolder = (path: string) =>
  path.replace(/\/index\.html$/, "/").replace(/\/([^/.]+)$/, "/$1/");

/** What a page of a site knows of its language. */
export function languagesOf<Language extends string>(site: Spoken<Language>) {
  const { codes, defaultLanguage, store, homeOf } = site;
  /** The language folder a way to the home page ends with. */
  const folder = new RegExp(`/(${codes.join("|")})/?$`);
  const known = (value: unknown) => codes.find((code) => code === value);

  /** The language an address asks for, if it asks for one. */
  const languageOf = (path: string) => known(homeOf(asFolder(path)).match(folder)?.[1]);

  /** The same address in another language: its folder in front of the page, or alone for the home page. */
  function addressIn(path: string, language: Language): string {
    const at = asFolder(path);
    const home = homeOf(at);
    if (!home.endsWith("/")) return path;
    return `${home.replace(folder, "/")}${languageFolder(language)}${at.slice(home.length)}`;
  }

  /** The reader's choice of language: kept for the next visit, and said by the address, which can be shared. */
  function settle(language: Language): void {
    store.keep("language", language);
    const path = addressIn(location.pathname, language);
    if (path !== location.pathname) moveTo("replace", path, location.hash);
  }

  /** The language a page opens in, and only that: the one its address asks for, else the reader's choice, else the
      browser's. */
  const first = (): Language =>
    languageOf(location.pathname) ??
    known(store.kept("language")) ??
    codes.find((code) => navigator.language.startsWith(code)) ??
    defaultLanguage;

  /**
   * The language of the address the reader goes back or forward to in the page: the one it asks for, else the one on
   * the screen. The store is not read: what it holds may have been chosen since, in another tab.
   */
  const spokenAt = (shown: Language): Language => languageOf(location.pathname) ?? shown;

  /**
   * For a page of one view: `speak` draws it again when going back or forward brings an address in another language
   * than the one `<html lang>` says. A link to a section of the page comes this way too.
   */
  function onReturn(speak: (language: Language) => void): void {
    addEventListener("popstate", () => {
      const shown = known(document.documentElement.lang) ?? defaultLanguage;
      const spoken = spokenAt(shown);
      if (spoken !== shown) speak(spoken);
    });
  }

  return { codes, languageOf, addressIn, settle, first, spokenAt, onReturn };
}
