// The pages of Menisk's site, each with its folder and its languages (kit/pages.ts): the build, the menus, the switch
// of the docs and the language of an address all read this file.
import { pagesOf } from "./kit/pages.ts";
import { DEFAULT_LANGUAGE, LANGUAGE_CODES, type Language } from "./text/words.ts";

/** The docs, in the order of the switch between them. */
export const DOCS = ["usage", "architecture"] as const;
export type DocPage = (typeof DOCS)[number];
/** The pages of text, made from the Markdown of the repository (build/texts.ts). None is one of the docs. */
export type TextKind = "legal";
/** A page of the site: the home page, a doc or a page of text. */
export type Kind = "home" | DocPage | TextKind;

export const SITE_PAGES = pagesOf<Kind, Language>({
  defaultLanguage: DEFAULT_LANGUAGE,
  pages: {
    home: { folder: "", languages: LANGUAGE_CODES },
    usage: { folder: "docs", languages: LANGUAGE_CODES },
    architecture: { folder: "docs/architecture", languages: LANGUAGE_CODES },
    legal: { folder: "legal", languages: LANGUAGE_CODES },
  },
});

export const { pageOf } = SITE_PAGES;

/** Whether a page is one of the docs, the ones the switch turns between. */
export const isDoc = (page: Kind): page is DocPage => DOCS.some((one) => one === page);
