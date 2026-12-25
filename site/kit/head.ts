// What a crawler or a link preview reads of a site. They run no JavaScript, so every page carries it in its HTML, in
// its own language: the build of a site writes it, from the facts the site gives here.
import { rootOf } from "./css.ts";
import { languageFolder } from "./language.ts";
import { requireHtml, requireNames } from "./names.ts";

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
  /**
   * The languages a kind of page is written in. Of several, each has its folder and its alternate, and the page with no
   * folder is in the default one; one alone is the language of the page, which then has neither.
   */
  languagesFor: (kind: Kind) => readonly [Language, ...Language[]];
  locales: Record<Language, string>;
  /** The language of a page that stands in no language folder. */
  defaultLanguage: Language;
  /** The text of the site's stylesheet, which defines the names the kit asks (names.ts). */
  theme: string;
  /** The name of the theme that gives the colour of the page by day and by night. */
  paper: string;
  /** Every kind of page. */
  kinds: readonly Kind[];
  /** The folder of a page from the home page, ending with a slash; nothing for the home page. */
  pathOf: (kind: Kind) => string;
  textOf: (kind: Kind, language: Language) => PageText;
  /** What the page is, as JSON-LD, or nothing. */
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

const attribute = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

const tag = (name: string, attributes: Record<string, string | number>) =>
  `<${name} ${Object.entries(attributes)
    .map(([key, value]) => `${key}="${attribute(String(value))}"`)
    .join(" ")}>`;

/** What `pattern` matches in `html`, replaced; throws unless it matches exactly once. */
function replaceOnce(html: string, pattern: RegExp, replacement: string): string {
  const found = html.match(pattern)?.length ?? 0;
  if (found !== 1) throw new Error(`the page holds ${pattern.source} ${found} times, not once`);
  return html.replace(new RegExp(pattern.source), () => replacement);
}

/** The head, the pages and the sitemap of one site. */
export function heads<Kind extends string, Language extends string>(site: Site<Kind, Language>) {
  const { address, name, image, languagesFor, locales, defaultLanguage, kinds, pathOf } = site;
  requireNames(site.theme);
  const paper = paperOf(site.theme, site.paper);
  const card = `${address}${image.file}`;

  /** The languages of a kind that have a folder of their own: none when it is written in one. */
  function foldersFor(kind: Kind): readonly Language[] {
    const spoken = languagesFor(kind);
    return spoken.length > 1 ? spoken : [];
  }

  /** The language of the page of a kind that stands in no language folder. */
  function plainLanguageOf(kind: Kind): Language {
    const [only, ...others] = languagesFor(kind);
    return others.length > 0 ? defaultLanguage : only;
  }

  /** The folder of a page in a language, from the folder of the site. */
  const folderOf = (kind: Kind, language: Language | "") =>
    `${languageFolder(language)}${pathOf(kind)}`;

  /**
   * The address of a page. A page with no language folder is the one a link without a language lands on, and it is the
   * `x-default` of those that have one.
   */
  const addressOfPage = (kind: Kind, language: Language | "") =>
    `${address}${folderOf(kind, language)}`;

  /** Every page of the site, in every language folder and without one. */
  const allPages = (): { kind: Kind; language: Language | "" }[] =>
    kinds.flatMap((kind) =>
      (["", ...foldersFor(kind)] as const).map((language) => ({ kind, language })),
    );

  /** The same page in its other languages, for a crawler: nothing to say of a page written in one. */
  function alternatesOf(kind: Kind): { hreflang: string; href: string }[] {
    const folders = foldersFor(kind);
    if (folders.length === 0) return [];
    return [
      ...folders.map((one) => ({ hreflang: one, href: addressOfPage(kind, one) })),
      { hreflang: "x-default", href: addressOfPage(kind, "") },
    ];
  }

  /** The tags of the head of one page, to replace its `<title>`. */
  function headOf(kind: Kind, language: Language | ""): string {
    const spoken = language || plainLanguageOf(kind);
    const text = site.textOf(kind, spoken);
    const url = addressOfPage(kind, language);
    const other = languagesFor(kind).filter((one) => one !== spoken);
    const lines = [
      `<title>${attribute(text.title)}</title>`,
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
    if (about)
      // A `<` in the JSON would close the script: it is written as its escape.
      lines.push(
        `<script type="application/ld+json">${JSON.stringify(about).replaceAll("<", "\\u003c")}</script>`,
      );
    return lines.join("\n    ");
  }

  /**
   * A page of the site from the HTML it is built from (`shell`): the file to write, from the folder of the site, with
   * its head, its language and its way to the files of the site, as many folders up as the page stands down.
   */
  function pageIn(shell: string, kind: Kind, language: Language | "") {
    const folder = folderOf(kind, language);
    const up = "../".repeat(folder.split("/").length - 1) || "./";
    requireHtml(shell, pathOf(kind) === "");
    const titled = replaceOnce(shell, /<title>[^<]*<\/title>/g, headOf(kind, language));
    const html = replaceOnce(
      titled,
      new RegExp(`<html lang="${defaultLanguage}">`, "g"),
      `<html lang="${language || plainLanguageOf(kind)}">`,
    ).replaceAll('="./', `="${up}`);
    return { file: `${folder}index.html`, html };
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

  return { addressOfPage, allPages, pageIn, sitemap };
}
