// The pages of Menisk's site beside its home page (kit/pages.ts): the build, the menus, the switch of the docs and the
// language of an address all read this file.
import { pagesOf } from "./kit/pages.ts";

/** The docs, in the order of the switch between them. */
export const DOCS = ["usage", "architecture"] as const;
export type DocPage = (typeof DOCS)[number];

/** Every page written in blocks: the docs, and the legal page, which is not one of them and stands alone. */
export type Page = DocPage | "legal";

/** The folder of each page, from the folder that holds the home page; the docs first, as the switch orders them. */
export const FOLDERS: Record<Page, string> = {
  usage: "docs",
  architecture: "docs/architecture",
  legal: "legal",
};

export const { pages: PAGES, pageAt, homeFrom, pageOf, homePathOf, isWritten } = pagesOf(FOLDERS);

/** Whether a page is one of the docs, the ones the switch turns between. */
export const isDoc = (page: Page): page is DocPage => DOCS.some((one) => one === page);
