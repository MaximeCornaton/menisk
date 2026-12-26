// The language the reader of a site sees: the one the address asks for, else the one kept, else the browser's. What an
// address says, and which languages a page is written in, are the pages' (pages.ts).
import { moveTo } from "./dom.ts";
import type { Store } from "./kept.ts";
import type { Pages } from "./pages.ts";

export interface Spoken<Page extends string, Language extends string> {
  pages: Pages<Page, Language>;
  store: Store;
}

/** What a switch of language asks of the languages of a site. */
export interface LanguageChoice<Language extends string> {
  /** The languages to choose among on the page being read: none when it is written in one. */
  offered: () => readonly Language[];
  /** The address of the page being read, in a language. */
  addressIn: (language: Language) => string;
  /** The reader's choice of a language, kept. */
  settle: (language: Language) => void;
}

/** What a page of a site knows of its language. */
export function languagesOf<Page extends string, Language extends string>({
  pages,
  store,
}: Spoken<Page, Language>) {
  const shownPage = () => pages.read(location.pathname).page;
  /** `value` when it is a language of `page`, else nothing. */
  const written = (page: Page, value: unknown) =>
    pages.languagesFor(page).find((code) => code === value);

  /** The language an address asks for, if it asks for one its page is written in. */
  function languageOf(path: string): Language | undefined {
    const { page, language } = pages.read(path);
    return written(page, language);
  }

  const offered = () => pages.foldersFor(shownPage());
  const addressIn = (language: Language) => pages.addressIn(location.pathname, language);

  /**
   * The way to a page, as every link the program draws writes it: whole, from the folder of the site, so that it holds
   * when the address of the reader changes, and in the language folder of that address when the page has that one. The
   * folder of the site is read in the base of the document, which is the address unless a page says another: the page
   * of a missing address does.
   */
  function linkTo(page: Page): string {
    const { root } = pages.read(new URL(document.baseURI).pathname);
    const { language } = pages.read(location.pathname);
    return `${root}${pages.folderFor(page, language)}`;
  }

  /**
   * Who comes from outside the site sees its first screen come in; who comes from another page of it finds the first
   * screen as it lives. A site ends at its own folder: another one may be served beside it, at the same origin.
   */
  function cameFromOutside(): boolean {
    const { root } = pages.read(location.pathname);
    return !document.referrer.startsWith(location.origin + root);
  }

  /** The reader's choice of language: kept for the next visit, and said by the address, which can be shared. */
  function settle(language: Language): void {
    store.keep("language", language);
    const path = addressIn(language);
    if (path !== location.pathname) moveTo("replace", path, location.hash);
  }

  /** The language a page opens in, and only that: the one its address asks for, else the reader's choice, else the
      browser's, else the one of the page. */
  function first(): Language {
    const page = shownPage();
    return (
      languageOf(location.pathname) ??
      written(page, store.kept("language")) ??
      pages.languagesFor(page).find((code) => navigator.language.startsWith(code)) ??
      pages.plainLanguageOf(page)
    );
  }

  /**
   * The language of the address the reader goes back or forward to in the page: the one it asks for, else the one on
   * the screen if the page has it. The store is not read: what it holds may have been chosen since, in another tab.
   */
  function spokenAt(shown: string): Language {
    const page = shownPage();
    return languageOf(location.pathname) ?? written(page, shown) ?? pages.plainLanguageOf(page);
  }

  /**
   * For a page of one view: `speak` draws it again when going back or forward brings an address in another language
   * than the one `<html lang>` says. A link to a section of the page comes this way too.
   */
  function onReturn(speak: (language: Language) => void): void {
    addEventListener("popstate", () => {
      const shown = document.documentElement.lang;
      const spoken = spokenAt(shown);
      if (spoken !== shown) speak(spoken);
    });
  }

  return {
    offered,
    addressIn,
    linkTo,
    cameFromOutside,
    languageOf,
    settle,
    first,
    spokenAt,
    onReturn,
  };
}
