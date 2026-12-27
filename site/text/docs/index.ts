import type { DocPage } from "../../pages.ts";
import type { Language } from "../words.ts";
import { architecture as architectureEn } from "./architecture.en.ts";
import { architecture as architectureFr } from "./architecture.fr.ts";
import type { Doc } from "./types.ts";
import { usage as usageEn } from "./usage.en.ts";
import { usage as usageFr } from "./usage.fr.ts";

const TEXTS: Record<Language, Record<DocPage, Doc>> = {
  en: { usage: usageEn, architecture: architectureEn },
  fr: { usage: usageFr, architecture: architectureFr },
};

export const docIn = (language: Language, page: DocPage): Doc => TEXTS[language][page];
