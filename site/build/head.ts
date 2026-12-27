// What Menisk says of itself to a crawler or a link preview (kit/head.ts writes it). The words are in site/text, the
// addresses are made from one constant.
import { join } from "node:path";
import { heads, type PageText } from "../kit/head.ts";
import { isDoc, type Kind, SITE_PAGES } from "../pages.ts";
import { AUTHOR, INSTALL_SCRIPT, SITE, SOURCE } from "../repository.ts";
import { docIn } from "../text/docs/index.ts";
import { type Language, wordsIn } from "../text/words.ts";
import { textPageOf } from "./texts.ts";

/** The card the links show, served from the folder of the site. */
export const IMAGE = { file: "social.png", width: 1280, height: 640 };
const LICENCE = "https://www.apache.org/licenses/LICENSE-2.0";

/** The title of a page that is not the home page, as a tab and a page of results show it. */
const inTab = (title: string) => `${title} · Menisk`;

function textOf(kind: Kind, language: Language): PageText {
  const words = wordsIn(language);
  const { imageAlt } = words.meta;
  if (kind === "home")
    return { title: words.meta.title, description: words.meta.description, imageAlt };
  if (!isDoc(kind)) {
    const { title, description } = textPageOf(kind, language);
    return { title: inTab(title), description, imageAlt };
  }
  const doc = docIn(language, kind);
  return { title: inTab(doc.title), description: doc.lead, imageAlt };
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
    sameAs: SOURCE,
  };
}

export const { addressOfPage, allPages, placeOf, pageIn, sitemap } = heads<Kind, Language>({
  address: SITE,
  name: "Menisk",
  author: AUTHOR,
  image: IMAGE,
  pages: SITE_PAGES,
  locales: { en: "en_US", fr: "fr_FR" },
  theme: await Bun.file(join(import.meta.dir, "..", "theme.css")).text(),
  paper: "--paper",
  textOf,
  about: (kind, language, text, url) =>
    kind === "home" ? application(language, text, url) : undefined,
});
