// The pages of Menisk's site, each with its folder and its languages (kit/pages.ts): the build, the menus, the switch
// of the docs and the language of an address all read this file.
import { pagesOf } from "./kit/pages.ts";
import { DEFAULT_LANGUAGE, LANGUAGE_CODES, type Language } from "./text/words.ts";

/** The docs, in the order of the switch between them. */
export const DOCS = ["usage", "architecture"] as const;
export type DocPage = (typeof DOCS)[number];

/** Every page written in blocks: the docs, and the legal page, which is not one of them and stands alone. */
export type Page = DocPage | "legal";
/** A page of the site: the home page, or one written in blocks. */
export type Kind = "home" | Page;

export const SITE_PAGES = pagesOf<Kind, Language>({
  defaultLanguage: DEFAULT_LANGUAGE,
  pages: {
    home: { folder: "", languages: LANGUAGE_CODES },
    usage: { folder: "docs", languages: LANGUAGE_CODES },
    architecture: { folder: "docs/architecture", languages: LANGUAGE_CODES },
    legal: { folder: "legal", languages: LANGUAGE_CODES },
  },
});

export const { pageOf, isWritten } = SITE_PAGES;

/** The pages written in blocks. */
export const PAGES: readonly Page[] = SITE_PAGES.names.filter(
  (name): name is Page => name !== "home",
);

/** Whether a page is one of the docs, the ones the switch turns between. */
export const isDoc = (page: Kind): page is DocPage => DOCS.some((one) => one === page);
