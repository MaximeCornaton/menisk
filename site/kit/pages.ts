// The pages of a site beside its home page, each in its own folder: where each one is, and which one an address is of.
// The addresses are made here and nowhere else, from the folders a site gives.

/** `folders` says the folder of each page, from the folder that holds the home page. */
export function pagesOf<Page extends string>(folders: Record<Page, string>) {
  const isPage = (name: string): name is Page => Object.hasOwn(folders, name);
  /** Every page, in the order the site gives them. */
  const pages: readonly Page[] = Object.keys(folders).filter(isPage);

  /** The address of a page, `home` being the way to the folder that holds the home page. */
  const pageAt = (home: string, page: Page) => `${home}${folders[page]}/`;

  /** The way back from a page to the folder that holds the home page. */
  const homeFrom = (page: Page) => "../".repeat(folders[page].split("/").length);

  /** The page an address is of, or nothing for the home page. */
  const pageOf = (path: string): Page | undefined =>
    pages.find((page) => new RegExp(`/${folders[page]}/?$`).test(path));

  /** The part of an address that leads to the home page: the folder of the page itself is taken off. */
  function homePathOf(path: string): string {
    const page = pageOf(path);
    return page ? path.slice(0, path.lastIndexOf(folders[page])) : path;
  }

  /** Whether a path is one of these pages: the way forward from the home page, which is the way back to it. */
  const isWritten = (path: string) => pageOf(path) !== undefined;

  return { pages, pageAt, homeFrom, pageOf, homePathOf, isWritten };
}
