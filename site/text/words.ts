import { SECOND } from "../../src/domain/rule.ts";
import { kept } from "../kept.ts";
import { FOLDERS, pageOf } from "../pages.ts";
import { en } from "./en.ts";
import { fr } from "./fr.ts";
import { countIn, figureIn } from "./numbers.ts";

export type Text = typeof en;
/** The languages of the site, in the order they are offered. */
export const LANGUAGE_CODES = ["en", "fr"] as const;
/** The language a page speaks when nothing says otherwise: the first offered. */
export const [DEFAULT_LANGUAGE] = LANGUAGE_CODES;
export type Language = (typeof LANGUAGE_CODES)[number];

/** Everything a section needs to speak: the text, and numbers written the way the language does. */
export interface Words extends Text {
  language: Language;
  /** One decimal, unless the amount needs two to say something. */
  gigabytes: (amount: number, decimals?: number) => string;
  percent: (part: number) => string;
  /** A time given in milliseconds, said in seconds from one second on. */
  duration: (milliseconds: number) => string;
  /** A count in a sentence: in words while it is small, else in figures (numbers.ts). */
  count: (amount: number) => string;
  /** A number in figures, its thousands kept together on one line. */
  figure: (amount: number) => string;
  /** A share in words, before what it is a share of: the nearest simple fraction when it is close, else a percentage. */
  fraction: (part: number) => string;
}

const TEXTS: Record<Language, Text> = { en, fr };

/** The simple fractions a share can be said as. */
export const FRACTIONS = [
  { name: "quarter", part: 1 / 4 },
  { name: "third", part: 1 / 3 },
  { name: "half", part: 1 / 2 },
  { name: "twoThirds", part: 2 / 3 },
  { name: "threeQuarters", part: 3 / 4 },
] as const;
export type Fraction = (typeof FRACTIONS)[number]["name"];
/** A share is said as the nearest simple fraction when it is within this of it, else as a percentage. */
export const FRACTION_TOLERANCE = 0.02;
/** The agents Menisk serves, by the names their makers give them: the same in every language. */
export const AGENT_NAMES = ["Claude Code", "Codex", "Gemini CLI", "Copilot CLI"] as const;

/** Each language by its own name. */
export const LANGUAGES: Record<Language, string> = { en: "English", fr: "Français" };

const isLanguage = (value: unknown): value is Language =>
  LANGUAGE_CODES.some((code) => code === value);
/** The language an address ends with: /fr/ or /en/. */
const ASKED_IN_ADDRESS = new RegExp(`/(${LANGUAGE_CODES.join("|")})/?$`);

export function wordsIn(language: Language): Words {
  const text = TEXTS[language];
  const percent = new Intl.NumberFormat(language, { style: "percent" });
  const distance = (part: number) => (one: { part: number }) => Math.abs(one.part - part);
  /** An amount with its unit, kept together on one line. */
  const inUnit = (amount: number, unit: Intl.NumberFormatOptions) =>
    amount.toLocaleString(language, { style: "unit", ...unit }).replace(/\s/, "\u00a0");
  return {
    ...text,
    language,
    gigabytes: (amount, maximumFractionDigits = 1) =>
      inUnit(amount, { unit: "gigabyte", maximumFractionDigits }),
    percent: (part) => percent.format(part),
    duration: (milliseconds) => {
      const [amount, unit] =
        milliseconds < SECOND ? [milliseconds, "millisecond"] : [milliseconds / SECOND, "second"];
      return inUnit(amount, { unit, unitDisplay: "long" });
    },
    count: countIn(language),
    figure: figureIn(language),
    fraction: (part) => {
      const away = distance(part);
      const nearest = FRACTIONS.reduce((best, one) => (away(one) < away(best) ? one : best));
      return away(nearest) <= FRACTION_TOLERANCE
        ? text.fractions[nearest.name]
        : text.fractions.percent(percent.format(part));
    },
  };
}

/**
 * The language the address asks for (/fr/ or /en/, in front of any page, so that a link is shared in one
 * language), else what the reader chose, else what the browser speaks.
 */
export function firstLanguage(): Language {
  const asked = homeOfAddress(location.pathname).match(ASKED_IN_ADDRESS)?.[1];
  if (isLanguage(asked)) return asked;
  const chosen = kept("language");
  if (isLanguage(chosen)) return chosen;
  return LANGUAGE_CODES.find((code) => navigator.language.startsWith(code)) ?? DEFAULT_LANGUAGE;
}

/** The part of an address that leads to the home page: the folder of the page itself is taken off. */
function homeOfAddress(path: string): string {
  const page = pageOf(path);
  return page ? path.slice(0, path.lastIndexOf(FOLDERS[page])) : path;
}

/** The same address in another language: /fr/ or /en/ in front of the page, or alone for the home page. */
export function addressIn(path: string, language: Language): string {
  const home = homeOfAddress(path);
  if (!home.endsWith("/")) return path;
  return `${home.replace(ASKED_IN_ADDRESS, "/")}${language}/${path.slice(home.length)}`;
}
