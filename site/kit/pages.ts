// The pages of a site, the home page among them: the folder of each and the languages it is written in. Every address
// of a site is made and read here. An address says its language by a folder named after it in front of the page
// (/fr/docs/), so that a link is shared in one language; a page written in one language has no such folder.

export interface PageFacts<Language extends string> {
  /** From the folder of the site, with no slash at either end; empty for the home page. */
  folder: string;
  languages: readonly [Language, ...Language[]];
}

export interface PageTable<Page extends string, Language extends string> {
  /** The language of a reader who asks for none: every page of several languages is written in it. */
  defaultLanguage: NoInfer<Language>;
  pages: Record<Page, PageFacts<Language>>;
}

/** The folder of a language in front of a page; nothing for no language. */
const languageFolder = (language: string) => (language ? `${language}/` : "");

/** An address as the folder it serves: no `index.html`, and the slash a folder ends with. */
const asFolder = (path: string) =>
  path.replace(/\/index\.html$/, "/").replace(/\/([^/.]+)$/, "/$1/");

/** An address up to its last slash: the folder it stands in. */
const baseOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

export function pagesOf<Page extends string, Language extends string>({
  defaultLanguage,
  pages,
}: PageTable<Page, Language>) {
  const isPage = (name: string): name is Page => Object.hasOwn(pages, name);
  /** Every page, in the order the site gives them. */
  const names: readonly Page[] = Object.keys(pages).filter(isPage);
  /** The folder of a page as an address writes it, ending with a slash; nothing for the home page. */
  const inside = (page: Page) => (pages[page].folder ? `${pages[page].folder}/` : "");
  /** The languages a page is written in. */
  const languagesFor = (page: Page) => pages[page].languages;
  /** The languages of a page that have a folder of their own: none when it is written in one. */
  const foldersFor = (page: Page): readonly Language[] =>
    languagesFor(page).length > 1 ? languagesFor(page) : [];
  /** The language of a page that stands in no language folder. */
  function plainLanguageOf(page: Page): Language {
    const [only, ...others] = languagesFor(page);
    return others.length > 0 ? defaultLanguage : only;
  }
  const siteLanguages = [...new Set(names.flatMap(languagesFor))];

  /** The one page that has no folder. */
  function homeOfSite(): Page {
    const [only, ...others] = names.filter((page) => pages[page].folder === "");
    if (!only || others.length > 0) throw new Error("one page of a site, its home, has no folder");
    return only;
  }
  const home = homeOfSite();
  for (const page of names) {
    const { folder } = pages[page];
    const [first = ""] = folder.split("/");
    if (folder.startsWith("/") || folder.endsWith("/"))
      throw new Error(`the folder of ${page} is written without a slash at its ends`);
    if (siteLanguages.some((code) => code === first))
      throw new Error(`the folder of ${page} is the folder of a language`);
    if (names.some((other) => other !== page && pages[other].folder === folder))
      throw new Error(`two pages have the folder of ${page}`);
    if (foldersFor(page).length > 0 && !languagesFor(page).includes(defaultLanguage))
      throw new Error(`${page} has several languages and not ${defaultLanguage}, the default`);
  }

  /**
   * The folder of a page in a language, or in no language folder, from the folder of the site. Throws for a language the
   * page is not written in.
   */
  function folderOf(page: Page, language: Language | ""): string {
    if (language && !languagesFor(page).includes(language))
      throw new Error(`${page} is not written in ${language}`);
    return `${languageFolder(foldersFor(page).length > 0 ? language : "")}${inside(page)}`;
  }

  /** The pages in folders, the longest first: a folder that ends like another is not taken for it. */
  const inFolders = names
    .filter((page) => page !== home)
    .toSorted((one, other) => inside(other).length - inside(one).length);

  /**
   * What an address says: the way to the folder of the site, the page, and the language of the folder it stands in. An
   * address that is of no other page is of the home page.
   */
  function read(path: string) {
    const at = asFolder(path);
    const base = baseOf(at);
    const page = inFolders.find((one) => base.endsWith(`/${inside(one)}`)) ?? home;
    const above = base.slice(0, base.length - inside(page).length);
    const language = siteLanguages.find((code) => above.endsWith(`/${languageFolder(code)}`));
    const root = above.slice(0, above.length - languageFolder(language ?? "").length);
    return { at, root, page, language };
  }

  /** The folder a reader of `language` finds a page in: the one of their language when the page has it, else its plain one. */
  const folderFor = (page: Page, language: string | undefined) =>
    folderOf(page, foldersFor(page).find((code) => code === language) ?? "");

  /** The same page as an address is of, in another language. */
  function addressIn(path: string, language: Language): string {
    const { at, root, page } = read(path);
    // A file of its own, as the page of a missing address may be, has no other language.
    return at.endsWith("/") ? `${root}${folderOf(page, language)}` : path;
  }

  /** The page an address is of, or nothing for the home page. */
  function pageOf(path: string): Page | undefined {
    const { page } = read(path);
    return page === home ? undefined : page;
  }

  /** Whether a path is one of the other pages: the way forward from the home page, which is the way back to it. */
  const isWritten = (path: string) => pageOf(path) !== undefined;

  return {
    defaultLanguage,
    names,
    home,
    languagesFor,
    foldersFor,
    plainLanguageOf,
    folderOf,
    folderFor,
    read,
    addressIn,
    pageOf,
    isWritten,
  };
}

/** The pages of one site, as its modules hand them around. */
export type Pages<Page extends string, Language extends string> = ReturnType<
  typeof pagesOf<Page, Language>
>;
