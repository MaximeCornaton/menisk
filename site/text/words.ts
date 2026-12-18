import { kept } from "../kept.ts";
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
/** The agents Menisk serves, by the names their makers give them: the same in every language. */
export const AGENT_NAMES = ["Claude Code", "Codex", "Gemini CLI", "Copilot CLI"] as const;

/** Each language by its own name. */
export const LANGUAGES: Record<Language, string> = { en: "English", fr: "Français" };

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

/**
 * The language the address asks for (/fr/ or /en/, in front of the page or of its docs, so that a link is shared in
 * one language), else what the reader chose, else what the browser speaks.
 */
export function firstLanguage(): Language {
  const asked = location.pathname.match(/\/(en|fr)(\/docs(\/[a-z-]+)?)?\/?$/)?.[1];
  if (asked === "en" || asked === "fr") return asked;
  const chosen = kept("language");
  if (chosen === "en" || chosen === "fr") return chosen;
  return navigator.language.startsWith("fr") ? "fr" : "en";
}

/** The same address in another language: /fr/ or /en/ in front of the docs, or alone for the home page. */
export function addressIn(path: string, language: Language): string {
  const found = path.match(/^(.*?\/)(?:(?:en|fr)\/)?((?:docs(?:\/[a-z-]+)?\/?)?)$/);
  if (!found) return path;
  return `${found[1]}${language}/${found[2] ?? ""}`;
}
