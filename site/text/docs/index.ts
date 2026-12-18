import type { Language } from "../words.ts";
import { architecture as architectureEn } from "./architecture.en.ts";
import { architecture as architectureFr } from "./architecture.fr.ts";
import type { Doc } from "./types.ts";
import { usage as usageEn } from "./usage.en.ts";
import { usage as usageFr } from "./usage.fr.ts";

/** The pages of the docs, in the order of the switch between them. */
export const PAGES = ["usage", "architecture"] as const;
export type Page = (typeof PAGES)[number];

const DOCS: Record<Language, Record<Page, Doc>> = {
  en: { usage: usageEn, architecture: architectureEn },
  fr: { usage: usageFr, architecture: architectureFr },
};

export const docIn = (language: Language, page: Page): Doc => DOCS[language][page];
