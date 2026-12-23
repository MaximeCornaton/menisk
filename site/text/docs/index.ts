import type { Page } from "../../pages.ts";
import type { Language } from "../words.ts";
import { architecture as architectureEn } from "./architecture.en.ts";
import { architecture as architectureFr } from "./architecture.fr.ts";
import { legal as legalEn } from "./legal.en.ts";
import { legal as legalFr } from "./legal.fr.ts";
import type { Doc } from "./types.ts";
import { usage as usageEn } from "./usage.en.ts";
import { usage as usageFr } from "./usage.fr.ts";

const TEXTS: Record<Language, Record<Page, Doc>> = {
  en: { usage: usageEn, architecture: architectureEn, legal: legalEn },
  fr: { usage: usageFr, architecture: architectureFr, legal: legalFr },
};

export const docIn = (language: Language, page: Page): Doc => TEXTS[language][page];
