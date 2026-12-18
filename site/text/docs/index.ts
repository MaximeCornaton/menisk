import type { Language } from "../words.ts";
import { architecture as architectureEn } from "./architecture.en.ts";
import { architecture as architectureFr } from "./architecture.fr.ts";
import { legal as legalEn } from "./legal.en.ts";
import { legal as legalFr } from "./legal.fr.ts";
import type { Doc } from "./types.ts";
import { usage as usageEn } from "./usage.en.ts";
import { usage as usageFr } from "./usage.fr.ts";

/** The pages of the docs, in the order of the switch between them. */
export const PAGES = ["usage", "architecture", "legal"] as const;
export type Page = (typeof PAGES)[number];

/** The address of each page under /docs/: the user guide is /docs/ itself. */
export const SLUGS: Record<Page, string> = {
  usage: "",
  architecture: "architecture",
  legal: "legal",
};

const DOCS: Record<Language, Record<Page, Doc>> = {
  en: { usage: usageEn, architecture: architectureEn, legal: legalEn },
  fr: { usage: usageFr, architecture: architectureFr, legal: legalFr },
};

export const docIn = (language: Language, page: Page): Doc => DOCS[language][page];
