import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { framing } from "../site/kit/frame.ts";
import { heads } from "../site/kit/head.ts";
import { storeOf } from "../site/kit/kept.ts";
import { languagesOf } from "../site/kit/language.ts";
import { DOC_IDS, HOME_IDS, PAGE_IDS } from "../site/kit/names.ts";
import { pagesOf } from "../site/kit/pages.ts";
import { fakeBrowser } from "./fake-page.ts";
import { AUTHOR, THEME } from "./kit-site.ts";

// Where the pages of a site are, what an address says and the way from one page to another, on a site whose pages are
// not all written in the same languages: the links are held against the files its build writes.

const { page: browser } = fakeBrowser();

type Language = "en" | "fr";
type Page = "home" | "guide" | "inside" | "notice";

const facts = {
  home: { folder: "", languages: ["en", "fr"] },
  guide: { folder: "docs", languages: ["en"] },
  inside: { folder: "docs/inside", languages: ["en", "fr"] },
  notice: { folder: "legal", languages: ["fr"] },
} as const;
const pages = pagesOf<Page, Language>({ defaultLanguage: "en", pages: facts });

describe("the pages of a site", () => {
  test("are where their folders say, and an address is known by them", () => {
    expect(pages.names).toEqual(["home", "guide", "inside", "notice"]);
    expect(pages.home).toBe("home");
    expect(
      ["/x/docs/", "/x/docs/inside", "/x/docs/inside/index.html", "/x/", "/x/fr/"].map(
        pages.pageOf,
      ),
    ).toEqual(["guide", "inside", "inside", undefined, undefined]);
    // A folder that bears the name of a page stands above the site: the way to the site keeps it.
    expect(pages.addressIn("/docs/site/docs/inside/", "fr")).toBe("/docs/site/fr/docs/inside/");
    expect(pages.read("/docs/site/docs/").root).toBe("/docs/site/");
    expect(pages.addressIn("/x/nothing.png", "fr")).toBe("/x/nothing.png");
  });

  test("a folder is read as it is written, not as a pattern", () => {
    const dotted = pagesOf<"home" | "notes", "en">({
      defaultLanguage: "en",
      pages: {
        home: { folder: "", languages: ["en"] },
        notes: { folder: "v1.0", languages: ["en"] },
      },
    });
    expect([dotted.pageOf("/x/v1.0/"), dotted.pageOf("/x/v100/")]).toEqual(["notes", undefined]);
  });

  test("are told apart by whole folders, the deepest first, whatever the order they are given in", () => {
    type Name = "home" | "docs" | "api" | "mine";
    const one = { languages: ["en", "fr"] } as const;
    const near = pagesOf<Name, "en" | "fr">({
      defaultLanguage: "en",
      pages: {
        home: { ...one, folder: "" },
        docs: { ...one, folder: "docs" },
        api: { ...one, folder: "api/docs" },
        mine: { ...one, folder: "mydocs" },
      },
    });
    expect(["/x/docs/", "/x/api/docs/", "/x/mydocs/", "/x/olddocs/"].map(near.pageOf)).toEqual([
      "docs",
      "api",
      "mine",
      undefined,
    ]);
    // A folder that ends like a language is not one.
    expect(near.read("/x/kitchen/docs/")).toMatchObject({
      root: "/x/kitchen/",
      language: undefined,
    });
  });

  test("are refused when two cannot be told apart, or one cannot be read", () => {
    const home = { folder: "", languages: ["en", "fr"] } as const;
    const site = (other: { folder: string; languages: readonly ["en" | "fr", ..."en"[]] }) => () =>
      pagesOf<"home" | "other", "en" | "fr">({
        defaultLanguage: "en",
        pages: { home, other },
      });
    expect(site({ folder: "docs", languages: ["en"] })).not.toThrow();
    expect(site({ folder: "", languages: ["en"] })).toThrow("has no folder");
    expect(site({ folder: "docs/", languages: ["en"] })).toThrow("slash");
    expect(site({ folder: "/docs", languages: ["en"] })).toThrow("slash");
    expect(site({ folder: "fr/docs", languages: ["en"] })).toThrow("folder of a language");
    expect(site({ folder: "docs", languages: ["fr", "en"] })).not.toThrow();
    expect(() =>
      pagesOf<"home" | "other", "en" | "fr" | "de">({
        defaultLanguage: "en",
        pages: { home, other: { folder: "docs", languages: ["fr", "de"] } },
      }),
    ).toThrow("the default");
    expect(() =>
      pagesOf<"home" | "one" | "two", "en">({
        defaultLanguage: "en",
        pages: {
          home: { folder: "", languages: ["en"] },
          one: { folder: "docs", languages: ["en"] },
          two: { folder: "docs", languages: ["en"] },
        },
      }),
    ).toThrow("two pages");
  });
});

/** Where the site of these tests is published; its files are also held as served from the root of a server. */
const ADDRESS = "https://example.org/x/";
const SERVED_AT = [new URL(ADDRESS).pathname, "/"];
const { linkTo } = languagesOf({ pages, store: storeOf("other") });

const published = {
  address: ADDRESS,
  name: "Other",
  author: AUTHOR,
  image: { file: "card.png", width: 2, height: 1 },
  pages,
  locales: { en: "en_GB", fr: "fr_FR" },
  theme: THEME,
  paper: "--ground",
  textOf: (kind: Page, language: Language) => ({
    title: `${kind} ${language}`,
    description: "d",
    imageAlt: "a",
  }),
  about: () => undefined,
};
const site = heads<Page, Language>(published);

describe("the built pages of a site", () => {
  const folder = mkdtempSync(join(tmpdir(), "site-pages-"));
  const out = join(folder, "dist");
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  beforeAll(async () => {
    const shell = (body: string, ids: readonly string[]) =>
      `<!doctype html><html lang="en"><head><title>t</title><script type="module" src="./page.ts"></script></head><body${body}><header id="top"><frame-top></frame-top></header>${ids
        .filter((id) => !PAGE_IDS.some((one) => one === id))
        .map((id) => `<p id="${id}"></p>`)
        .join("")}<footer id="bottom"><frame-bottom></frame-bottom></footer></body></html>`;
    await Bun.write(join(folder, "mark.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await Bun.write(join(folder, "page.ts"), "");
    await Bun.write(join(folder, "index.html"), shell("", HOME_IDS));
    await Bun.write(
      join(folder, "docs.html"),
      shell(' data-home="%%HOME%%" data-page="%%PAGE%%"', DOC_IDS),
    );
    const { success } = await Bun.build({
      entrypoints: ["index.html", "docs.html"].map((name) => join(folder, name)),
      outdir: join(folder, "shells"),
      plugins: [framing({ name: "other", logo: "./mark.svg" }, (path) => Bun.file(path).text())],
    });
    expect(success).toBe(true);
    const textOf = (name: string) => Bun.file(join(folder, "shells", name)).text();
    const home = await textOf("index.html");
    const blocks = await textOf("docs.html");
    for (const { kind, language } of site.allPages()) {
      const { file, html } = site.pageIn(kind === "home" ? home : blocks, kind, language);
      await Bun.write(join(out, file), html);
    }
  });

  /** The built page that `link`, on the page at `from`, leads to on a site served at `root`: its page and language. */
  function ledTo(root: string, from: string, link: string) {
    const { pathname } = new URL(link, `https://example.org${from}`);
    expect(pathname).toStartWith(root);
    const file = join(out, pathname.slice(root.length), "index.html");
    if (!existsSync(file)) throw new Error(`${link} from ${from} leads to ${pathname}: no page`);
    const html = readFileSync(file, "utf8");
    const page = html.match(/ data-page="(\w+)"/)?.[1] ?? "home";
    return { page, language: html.match(/<html lang="(\w+)">/)?.[1] };
  }

  /** Every page as the site writes it: its file, the folder it stands in and the language it is read in. */
  const written = SERVED_AT.flatMap((root) =>
    site.allPages().map(({ kind, language }) => ({
      root,
      from: `${root}${pages.folderOf(kind, language)}`,
      kind,
      language,
    })),
  );
  /** The language a reader of `language` finds `page` in: theirs when it has a folder for it, else its plain one. */
  const readIn = (page: Page, language: Language | "") =>
    pages.foldersFor(page).find((code) => code === language) ?? pages.plainLanguageOf(page);

  test("each link the program draws leads to a built page, in the reader's language when the page has it", () => {
    expect(written).toHaveLength(16);
    for (const { root, from, language } of written)
      for (const target of pages.names) {
        browser.address = `https://example.org${from}`;
        expect([from, ledTo(root, from, linkTo(target))]).toEqual([
          from,
          { page: target, language: readIn(target, language) },
        ]);
      }
  });

  test("a link drawn before the address takes another language of its page still leads there", () => {
    for (const { root, from, kind, language } of written)
      for (const target of pages.names) {
        browser.address = `https://example.org${from}`;
        const link = linkTo(target);
        // The address a press on a language or a step back moves to.
        for (const later of ["", ...pages.foldersFor(kind)] as const)
          expect(ledTo(root, `${root}${pages.folderOf(kind, later)}`, link)).toEqual({
            page: target,
            language: readIn(target, language),
          });
      }
  });

  test("the page of a missing address, whose base is the folder of the site, draws links that lead there", () => {
    for (const root of SERVED_AT)
      for (const missing of ["nothing", "gone/deeper/", "docs-old/at/any/depth"]) {
        browser.address = `https://example.org${root}${missing}`;
        browser.base = root;
        for (const target of pages.names)
          expect(ledTo(root, `${root}${missing}`, linkTo(target))).toEqual({
            page: target,
            language: pages.plainLanguageOf(target),
          });
      }
    // The base says the folder of the site only: the language is the one of the address.
    browser.address = "https://example.org/x/fr/nothing.png";
    browser.base = "/x/";
    expect(ledTo("/x/", "/x/fr/nothing.png", linkTo("home")).language).toBe("fr");
  });

  test("a step back says a language only when the page has it", () => {
    const { spokenAt } = languagesOf({ pages, store: storeOf("other") });
    browser.address = "https://example.org/x/docs/";
    expect(spokenAt("fr")).toBe("en");
    browser.address = "https://example.org/x/docs/inside/";
    expect(spokenAt("fr")).toBe("fr");
  });

  test("the switch of each page leads to that page in each of its languages", () => {
    for (const { root, from, kind } of written)
      for (const language of pages.languagesFor(kind))
        expect(ledTo(root, from, pages.addressIn(from, language))).toEqual({
          page: kind,
          language,
        });
  });

  test("the way home and the brand that the build writes lead to the home page of their reader", () => {
    for (const { root, from, kind, language } of written) {
      if (kind === "home") continue;
      const html = readFileSync(join(out, from.slice(root.length), "index.html"), "utf8");
      const home = html.match(/ data-home="([^"]*)"/)?.[1] ?? "";
      expect(home).toStartWith(".");
      expect(ledTo(root, from, home)).toEqual({ page: "home", language: readIn("home", language) });
      expect(html).toContain(`<a class="brand" href="${home}">`);
      expect(html).not.toContain("%%");
    }
  });

  test("a page is not asked for in a language it is not written in", () => {
    for (const asked of [
      () => pages.folderOf("guide", "fr"),
      () => pages.addressIn("/x/docs/", "fr"),
      () => site.addressOfPage("notice", "en"),
      () => site.pageIn("", "guide", "fr"),
    ])
      expect(asked).toThrow("is not written in");
    // Its one language is its plain address.
    expect(pages.folderOf("notice", "fr")).toBe("legal/");
  });

  test("a site is not published where one of its addresses would read as another", () => {
    for (const address of [
      "https://example.org/docs/",
      "https://example.org/x/fr/",
      "https://example.org/x",
    ])
      expect(() => heads({ ...published, address })).toThrow("does not read back");
    // Its home reads right there: only the pages below it say the folder is one of theirs.
    const under = pagesOf<"home" | "api", "en">({
      defaultLanguage: "en",
      pages: {
        home: { folder: "", languages: ["en"] },
        api: { folder: "api/docs", languages: ["en"] },
      },
    });
    const site = {
      ...published,
      pages: under,
      locales: { en: "en_GB" },
      textOf: () => ({ title: "t", description: "d", imageAlt: "a" }),
    };
    expect(() => heads({ ...site, address: "https://example.org/x/" })).not.toThrow();
    const nested = pagesOf<"home" | "api" | "docs", "en">({
      defaultLanguage: "en",
      pages: {
        home: { folder: "", languages: ["en"] },
        api: { folder: "api/docs", languages: ["en"] },
        docs: { folder: "docs", languages: ["en"] },
      },
    });
    expect(() => heads({ ...site, pages: nested, address: "https://example.org/x/api/" })).toThrow(
      "does not read back",
    );
    // A single address, which no other page can catch: only the folder of the site says it lacks its final slash.
    const alone = pagesOf<"home", "en">({
      defaultLanguage: "en",
      pages: { home: { folder: "", languages: ["en"] } },
    });
    expect(() => heads({ ...site, pages: alone, address: "https://example.org/x" })).toThrow(
      "does not read back",
    );
  });
});
