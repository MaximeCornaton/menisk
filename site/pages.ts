// Every page of the site but the home page, and where each one is. The addresses are made here and nowhere else: the
// build, the menus, the switch of the docs and the language of an address all read this file.

/** The docs, in the order of the switch between them. */
export const DOCS = ["usage", "architecture"] as const;
export type DocPage = (typeof DOCS)[number];

/** Every page written in blocks: the docs, and the legal page, which is not one of them and stands alone. */
export const PAGES = [...DOCS, "legal"] as const;
export type Page = (typeof PAGES)[number];

/** The folder of each page, from the folder that holds the home page. */
export const FOLDERS: Record<Page, string> = {
  usage: "docs",
  architecture: "docs/architecture",
  legal: "legal",
};

/** Whether a page is one of the docs, the ones the switch turns between. */
export const isDoc = (page: Page): page is DocPage => DOCS.some((one) => one === page);

/** The address of a page, `home` being the way to the folder that holds the home page. */
export const pageAt = (home: string, page: Page) => `${home}${FOLDERS[page]}/`;

/** The way back from a page to the folder that holds the home page. */
export const homeFrom = (page: Page) => "../".repeat(FOLDERS[page].split("/").length);

/** The page an address is of, or nothing for the home page. */
export const pageOf = (path: string): Page | undefined =>
  PAGES.find((page) => new RegExp(`/${FOLDERS[page]}/?$`).test(path));

/** The part of an address that leads to the home page: the folder of the page itself is taken off. */
export function homePathOf(path: string): string {
  const page = pageOf(path);
  return page ? path.slice(0, path.lastIndexOf(FOLDERS[page])) : path;
}

/** Whether a path is a page written in blocks: the way forward from the home page, which is the way back to it. */
export const isWritten = (path: string) => pageOf(path) !== undefined;
