import { en } from "./en.ts";
import { fr } from "./fr.ts";

export type Text = typeof en;
export type Language = "en" | "fr";

/** Everything a section needs to speak: the text, and numbers written the way the language does. */
export interface Words extends Text {
  language: Language;
  /** One decimal, unless the amount needs two to say something. */
  gigabytes: (amount: number, decimals?: number) => string;
  percent: (part: number) => string;
}

const TEXTS: Record<Language, Text> = { en, fr };
/** Each language by its own name. */
export const LANGUAGES: Record<Language, string> = { en: "English", fr: "Français" };
const KEPT = "menisk-language";

export function wordsIn(language: Language): Words {
  const percent = new Intl.NumberFormat(language, { style: "percent" });
  return {
    ...TEXTS[language],
    language,
    gigabytes: (amount, maximumFractionDigits = 1) =>
      amount
        .toLocaleString(language, { style: "unit", unit: "gigabyte", maximumFractionDigits })
        .replace(/\s/, "\u00a0"),
    percent: (part) => percent.format(part),
  };
}

/** What the reader chose, else what the browser speaks. */
export function firstLanguage(): Language {
  const kept = storage()?.getItem(KEPT);
  if (kept === "en" || kept === "fr") return kept;
  return navigator.language.startsWith("fr") ? "fr" : "en";
}

export function keepLanguage(language: Language): void {
  storage()?.setItem(KEPT, language);
}

/** A browser that refuses cookies throws on the mere name of it. */
function storage(): Storage | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}
