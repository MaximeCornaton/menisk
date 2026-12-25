// What a crawler or a link preview reads of a site. They run no JavaScript, so every page carries it in its HTML, in
// its own language: the build of a site writes it, from the facts the site gives here.
import { AUTHOR } from "./author.ts";
import { rootOf } from "./css.ts";
import { escaped, replaceOnce } from "./html.ts";
import { requireHtml, requireNames } from "./names.ts";
import type { Pages } from "./pages.ts";

/** A colour of the page by day and by night, as a browser reads it outside a stylesheet. */
export interface Paper {
  light: string;
  dark: string;
}

/** The words of one page in one language. */
export interface PageText {
  title: string;
  description: string;
  /** What the card of the links shows. */
  imageAlt: string;
}

export interface Site<Kind extends string, Language extends string> {
  /** Where the site is served, ending with a slash. */
  address: string;
  name: string;
  /** The card the links show, served from the folder of the home page. */
  image: { file: string; width: number; height: number };
  /** Every page of the site, with its folder and its languages; a kind of page is its name there. */
  pages: Pages<Kind, Language>;
  locales: Record<Language, string>;
  /** The text of the site's stylesheet, which defines the names the kit asks (names.ts). */
  theme: string;
  /** The name of the theme that gives the colour of the page by day and by night. */
  paper: string;
  textOf: (kind: Kind, language: Language) => PageText;
  /** What the page is, as JSON-LD, or nothing; the kit adds who made it. */
  about: (kind: Kind, language: Language, text: PageText, url: string) => object | undefined;
}

const VARIABLE = /var\(\s*(--[\w-]+)\s*\)/g;

/** The two values of `light-dark(...)`, parted at the comma that stands in no parentheses of their own. */
function pairOf(value: string): string[] {
  const inside = value.match(/^light-dark\((.*)\)$/s)?.[1] ?? "";
  const parts = [""];
  let depth = 0;
  for (const char of inside) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === "," && depth === 0) parts.push("");
    else parts[parts.length - 1] += char;
  }
  return parts.map((one) => one.trim()).filter(Boolean);
}

/**
 * The colour of the page by day and by night, read from the stylesheet that names it: `name` is a `light-dark()` pair
 * of its `:root`, and a `var()` in it is read from the same place. It refuses what is not such a pair, or keeps a
 * `var()` (a fallback); whether each of the two is a colour is not checked.
 */
export function paperOf(theme: string, name: string): Paper {
  const root = rootOf(theme);
  const resolved = (token: string, seen: readonly string[]): string => {
    const value = root.get(token);
    if (value === undefined || seen.includes(token))
      throw new Error(`the theme gives ${token} no value in its :root`);
    return value.replace(VARIABLE, (_, inner: string) => resolved(inner, [...seen, token]));
  };
  const [light, dark, ...more] = pairOf(resolved(name, []));
  if (!light || !dark || more.length > 0 || `${light}${dark}`.includes("var("))
    throw new Error(`${name} is not a light-dark() pair in the theme`);
  return { light, dark };
}

const tag = (name: string, attributes: Record<string, string | number>) =>
  `<${name} ${Object.entries(attributes)
    .map(([key, value]) => `${key}="${escaped(String(value))}"`)
    .join(" ")}>`;

/** The way from one folder of a site to another, as a relative link: each file knows where it stands. */
function stepsBetween(from: string, to: string): string {
  const here = from.split("/").slice(0, -1);
  const there = to.split("/").slice(0, -1);
  const parted = here.findIndex((part, index) => part !== there[index]);
  const shared = parted < 0 ? here.length : parted;
  const down = there.slice(shared).map((part) => `${part}/`);
  return `${"../".repeat(here.length - shared)}${down.join("")}` || "./";
}

/** The head, the pages and the sitemap of one site. */
export function heads<Kind extends string, Language extends string>(site: Site<Kind, Language>) {
  const { address, name, image, pages, locales } = site;
  requireNames(site.theme);
  const paper = paperOf(site.theme, site.paper);
  const card = `${address}${image.file}`;

  /**
   * The address of a page. A page with no language folder is the one a link without a language lands on, and it is the
   * `x-default` of those that have one.
   */
  const addressOfPage = (kind: Kind, language: Language | "") =>
    `${address}${pages.folderOf(kind, language)}`;

  /** Every page of the site, in every language folder and without one. */
  const allPages = (): { kind: Kind; language: Language | "" }[] =>
    pages.names.flatMap((kind) =>
      (["", ...pages.foldersFor(kind)] as const).map((language) => ({ kind, language })),
    );

  // A page reads the folder of the site in its address: published at `address`, every address must give it back, which
  // a folder of `address` named as a page or a language, or no slash at its end, would prevent.
  const root = new URL(address).pathname;
  for (const { kind, language } of allPages()) {
    const url = addressOfPage(kind, language);
    if (pages.read(new URL(url).pathname).root !== root)
      throw new Error(`the site cannot be published at ${address}: ${url} does not read back`);
  }

  /** The same page in its other languages, for a crawler: nothing to say of a page written in one. */
  function alternatesOf(kind: Kind): { hreflang: string; href: string }[] {
    const folders = pages.foldersFor(kind);
    if (folders.length === 0) return [];
    return [
      ...folders.map((one) => ({ hreflang: one, href: addressOfPage(kind, one) })),
      { hreflang: "x-default", href: addressOfPage(kind, "") },
    ];
  }

  /** The tags of the head of one page, to replace its `<title>`. */
  function headOf(kind: Kind, language: Language | ""): string {
    const spoken = language || pages.plainLanguageOf(kind);
    const text = site.textOf(kind, spoken);
    const url = addressOfPage(kind, language);
    const other = pages.languagesFor(kind).filter((one) => one !== spoken);
    const lines = [
      `<title>${escaped(text.title)}</title>`,
      tag("meta", { name: "description", content: text.description }),
      tag("link", { rel: "canonical", href: url }),
      ...alternatesOf(kind).map((one) => tag("link", { rel: "alternate", ...one })),
      tag("meta", {
        name: "theme-color",
        content: paper.light,
        media: "(prefers-color-scheme: light)",
      }),
      tag("meta", {
        name: "theme-color",
        content: paper.dark,
        media: "(prefers-color-scheme: dark)",
      }),
      tag("meta", { property: "og:type", content: "website" }),
      tag("meta", { property: "og:site_name", content: name }),
      tag("meta", { property: "og:title", content: text.title }),
      tag("meta", { property: "og:description", content: text.description }),
      tag("meta", { property: "og:url", content: url }),
      tag("meta", { property: "og:image", content: card }),
      tag("meta", { property: "og:image:width", content: image.width }),
      tag("meta", { property: "og:image:height", content: image.height }),
      tag("meta", { property: "og:image:alt", content: text.imageAlt }),
      tag("meta", { property: "og:locale", content: locales[spoken] }),
      ...other.map((one) =>
        tag("meta", { property: "og:locale:alternate", content: locales[one] }),
      ),
      tag("meta", { name: "twitter:card", content: "summary_large_image" }),
      tag("meta", { name: "twitter:title", content: text.title }),
      tag("meta", { name: "twitter:description", content: text.description }),
      tag("meta", { name: "twitter:image", content: card }),
      tag("meta", { name: "twitter:image:alt", content: text.imageAlt }),
    ];
    const about = site.about(kind, spoken, text, url);
    if (about) {
      const signed = { ...about, author: { "@type": "Person", ...AUTHOR } };
      // A `<` in the JSON would close the script: it is written as its escape.
      lines.push(
        `<script type="application/ld+json">${JSON.stringify(signed).replaceAll("<", "\\u003c")}</script>`,
      );
    }
    return lines.join("\n    ");
  }

  /** Where a page stands: its folder, its file from the folder of the site, its address, and the language it speaks. */
  function placeOf(kind: Kind, language: Language | "") {
    const folder = pages.folderOf(kind, language);
    return {
      folder,
      file: `${folder}index.html`,
      url: addressOfPage(kind, language),
      spoken: language || pages.plainLanguageOf(kind),
    };
  }

  /**
   * A page of the site from the HTML it is built from (`shell`): the file to write, from the folder of the site, with
   * its head, its language and its way to the files of the site, as many folders up as the page stands down. Where the
   * shell says `%%HOME%%` it writes the way to the home page, and the name of the page where it says `%%PAGE%%`.
   * The script of the home page holds back its first paint, so that the words written in it (build/written.ts) are first
   * shown as the script draws them. Returns too where the page stands (placeOf).
   */
  function pageIn(shell: string, kind: Kind, language: Language | "") {
    const { folder, file, url, spoken } = placeOf(kind, language);
    const up = stepsBetween(folder, "");
    const home = stepsBetween(folder, pages.folderFor(pages.home, language));
    requireHtml(shell, kind === pages.home);
    const titled = replaceOnce(shell, /<title>[^<]*<\/title>/, headOf(kind, language));
    const spelled = replaceOnce(
      titled,
      new RegExp(`<html lang="${pages.defaultLanguage}">`),
      `<html lang="${spoken}">`,
    )
      .replaceAll('="./', `="${up}`)
      .replaceAll("%%HOME%%", () => home)
      .replaceAll("%%PAGE%%", () => kind);
    const html =
      kind === pages.home
        ? replaceOnce(spelled, /<script type="module"/, '<script type="module" blocking="render"')
        : spelled;
    return { file, html, url, spoken };
  }

  /** Every page in every language, each with the same alternates as its head. */
  function sitemap(): string {
    const entries = allPages().map(({ kind, language }) => {
      const alternates = alternatesOf(kind).map(
        ({ hreflang, href }) =>
          `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${href}"/>`,
      );
      const loc = `    <loc>${addressOfPage(kind, language)}</loc>`;
      return ["  <url>", loc, ...alternates, "  </url>"].join("\n");
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join("\n")}\n</urlset>\n`;
  }

  return { addressOfPage, allPages, placeOf, pageIn, sitemap };
}
