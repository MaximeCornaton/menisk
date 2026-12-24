// What Menisk says of itself to a crawler or a link preview (kit/head.ts writes it). The words are in site/text, the
// addresses are made from one constant.
import { join } from "node:path";
import { heads, type PageText, paperOf } from "../kit/head.ts";
import { PAGES, type Page, pageAt } from "../pages.ts";
import { INSTALL_SCRIPT, SITE, SOURCE } from "../repository.ts";
import { docIn } from "../text/docs/index.ts";
import { DEFAULT_LANGUAGE, LANGUAGE_CODES, type Language, wordsIn } from "../text/words.ts";

/** The card the links show, served from the folder of the site. */
export const IMAGE = { file: "social.png", width: 1280, height: 640 };
const LICENCE = "https://www.apache.org/licenses/LICENSE-2.0";

/** A page of the site: the home page, or one written in blocks. */
export type Kind = "home" | Page;

function textOf(kind: Kind, language: Language): PageText {
  const words = wordsIn(language);
  const { imageAlt } = words.meta;
  if (kind === "home")
    return { title: words.meta.title, description: words.meta.description, imageAlt };
  const doc = docIn(language, kind);
  return { title: `${doc.title} · Menisk`, description: doc.lead, imageAlt };
}

function application(language: Language, text: PageText, url: string) {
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

export const { addressOfPage, allPages, pageIn, robots, sitemap } = heads<Kind, Language>({
  address: SITE,
  name: "Menisk",
  image: IMAGE,
  languages: LANGUAGE_CODES,
  locales: { en: "en_US", fr: "fr_FR" },
  defaultLanguage: DEFAULT_LANGUAGE,
  paper: paperOf(await Bun.file(join(import.meta.dir, "..", "theme.css")).text(), "--paper"),
  kinds: ["home", ...PAGES],
  pathOf: (kind) => (kind === "home" ? "" : pageAt("", kind)),
  textOf,
  about: (kind, language, text, url) =>
    kind === "home" ? application(language, text, url) : undefined,
});
