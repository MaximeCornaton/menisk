// What a crawler or a link preview reads of a page. They do not run JavaScript, so every page carries it in its HTML,
// in its own language. The words are in site/text, the addresses are made here from one constant.
import { INSTALL_SCRIPT, SITE, SOURCE } from "../repository.ts";
import { docIn, PAGES, type Page } from "../text/docs/index.ts";
import { type Language, wordsIn } from "../text/words.ts";
import { DOCS, folderOf } from "./docs.ts";

export const LANGUAGES: readonly Language[] = ["en", "fr"];
const LOCALES: Record<Language, string> = { en: "en_US", fr: "fr_FR" };
/** The card the links show, served from the folder of the site. */
export const IMAGE = { file: "social.png", width: 1280, height: 640 };
const LICENCE = "https://www.apache.org/licenses/LICENSE-2.0";

/** A page of the site: the home page, or one of the docs. */
export type Kind = "home" | Page;

/** Its folder under a language folder: "" for the home page, `docs/architecture` for a doc. */
const folderOfKind = (kind: Kind) => {
  const doc = DOCS.find(({ id }) => id === kind);
  return doc ? folderOf(doc) : "";
};
const folderWithSlash = (folder: string) => (folder ? `${folder}/` : "");

/**
 * The address of a page. A page with no language folder is the one a link without a language lands on: in English,
 * and it is the `x-default` of the other two.
 */
export const addressOfPage = (kind: Kind, language: Language | ""): string =>
  `${SITE}${language ? `${language}/` : ""}${folderWithSlash(folderOfKind(kind))}`;

/** Every page of the site, in every language folder and without one. */
export const allPages = (): { kind: Kind; language: Language | "" }[] =>
  (["home", ...PAGES] as Kind[]).flatMap((kind) =>
    (["", ...LANGUAGES] as const).map((language) => ({ kind, language })),
  );

export function textOf(kind: Kind, language: Language): { title: string; description: string } {
  const words = wordsIn(language);
  if (kind === "home") return { title: words.meta.title, description: words.meta.description };
  const doc = docIn(language, kind);
  return { title: `${doc.title} · Menisk`, description: doc.lead };
}

const attribute = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

const tag = (name: string, attributes: Record<string, string | number>) =>
  `<${name} ${Object.entries(attributes)
    .map(([key, value]) => `${key}="${attribute(String(value))}"`)
    .join(" ")}>`;

/** The colour of the page in the day and in the night, read from the theme where it is named. */
export function paperOf(theme: string): { light: string; dark: string } {
  const found = theme.match(/--paper:\s*light-dark\(\s*([^,\s]+)\s*,\s*([^)\s]+)\s*\)/);
  if (!found) throw new Error("--paper is not a light-dark() pair in site/theme.css");
  return { light: found[1] ?? "", dark: found[2] ?? "" };
}

function application(language: Language, text: { description: string }, url: string) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Menisk",
    description: text.description,
    inLanguage: language,
    url,
    image: `${SITE}${IMAGE.file}`,
    operatingSystem: "macOS, Linux",
    applicationCategory: "DeveloperApplication",
    offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
    license: LICENCE,
    downloadUrl: INSTALL_SCRIPT,
    codeRepository: SOURCE,
  };
}

/** The tags of the head of one page, to replace its `<title>`. */
export function headOf(
  kind: Kind,
  language: Language | "",
  paper: { light: string; dark: string },
): string {
  const spoken: Language = language || "en";
  const text = textOf(kind, spoken);
  const url = addressOfPage(kind, language);
  const other = LANGUAGES.filter((one) => one !== spoken);
  const lines = [
    `<title>${attribute(text.title)}</title>`,
    tag("meta", { name: "description", content: text.description }),
    tag("link", { rel: "canonical", href: url }),
    ...LANGUAGES.map((one) =>
      tag("link", { rel: "alternate", hreflang: one, href: addressOfPage(kind, one) }),
    ),
    tag("link", { rel: "alternate", hreflang: "x-default", href: addressOfPage(kind, "") }),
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
    tag("meta", { property: "og:site_name", content: "Menisk" }),
    tag("meta", { property: "og:title", content: text.title }),
    tag("meta", { property: "og:description", content: text.description }),
    tag("meta", { property: "og:url", content: url }),
    tag("meta", { property: "og:image", content: `${SITE}${IMAGE.file}` }),
    tag("meta", { property: "og:image:width", content: IMAGE.width }),
    tag("meta", { property: "og:image:height", content: IMAGE.height }),
    tag("meta", { property: "og:image:alt", content: wordsIn(spoken).meta.imageAlt }),
    tag("meta", { property: "og:locale", content: LOCALES[spoken] }),
    ...other.map((one) => tag("meta", { property: "og:locale:alternate", content: LOCALES[one] })),
    tag("meta", { name: "twitter:card", content: "summary_large_image" }),
    tag("meta", { name: "twitter:title", content: text.title }),
    tag("meta", { name: "twitter:description", content: text.description }),
    tag("meta", { name: "twitter:image", content: `${SITE}${IMAGE.file}` }),
    tag("meta", { name: "twitter:image:alt", content: wordsIn(spoken).meta.imageAlt }),
  ];
  if (kind === "home")
    // A `<` in the JSON would close the script: it is written as its escape.
    lines.push(
      `<script type="application/ld+json">${JSON.stringify(application(spoken, text, url)).replaceAll("<", "\\u003c")}</script>`,
    );
  return lines.join("\n    ");
}

export const robots = () => `User-agent: *\nAllow: /\n\nSitemap: ${SITE}sitemap.xml\n`;

/** Every page in every language, each with the same alternates as its head. */
export function sitemap(): string {
  const entries = allPages().map(({ kind, language }) => {
    const alternates = [
      ...LANGUAGES.map((one) => ({ hreflang: one, href: addressOfPage(kind, one) })),
      { hreflang: "x-default", href: addressOfPage(kind, "") },
    ].map(
      ({ hreflang, href }) =>
        `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${href}"/>`,
    );
    return `  <url>\n    <loc>${addressOfPage(kind, language)}</loc>\n${alternates.join("\n")}\n  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join("\n")}\n</urlset>\n`;
}
