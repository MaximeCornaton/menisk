import { DAY } from "../../src/domain/units.ts";
import type { Language } from "./words.ts";

/**
 * Numbers as each language writes them: a count in a sentence is spelled out up to a limit, in figures above it. The
 * one home of number words: the formatters of `wordsIn` and the texts themselves count through here.
 */

const TEN = 10;
const HUNDRED = 100;
/** Counts up to this are written in words in a sentence; above it, in figures. */
export const IN_WORDS_UP_TO = HUNDRED;

const EN_UNITS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
] as const;
const EN_TENS = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];
/** A hundred, standing alone: in English the count carries its own article. */
const EN_HUNDRED = "a hundred";

/** What the site counts is commands, a feminine word in French: one is "une", twenty-one "vingt et une". */
const FR_UNITS = [
  "zéro",
  "une",
  "deux",
  "trois",
  "quatre",
  "cinq",
  "six",
  "sept",
  "huit",
  "neuf",
  "dix",
  "onze",
  "douze",
  "treize",
  "quatorze",
  "quinze",
  "seize",
] as const;
const FR_TENS = ["", "dix", "vingt", "trente", "quarante", "cinquante"];
/** From sixty, French counts by twenties: the word of the score, then what is left, up to nineteen. Alone, the score
    has its own form; a one after it is joined by "et" or by a hyphen. */
const FR_SCORES = [
  { from: 80, word: "quatre-vingt", alone: "quatre-vingts", joinsOne: "-" },
  { from: 60, word: "soixante", alone: "soixante", joinsOne: " et " },
] as const;
const FR_HUNDRED = "cent";

/** The word at a place of a table; a count the table does not hold is a mistake of the caller. */
function wordOf(table: readonly string[], index: number): string {
  const word = table[index];
  if (word === undefined) throw new RangeError(`no word for ${index}`);
  return word;
}

function english(count: number): string {
  if (count < EN_UNITS.length) return wordOf(EN_UNITS, count);
  if (count === HUNDRED) return EN_HUNDRED;
  const unit = count % TEN;
  const tens = wordOf(EN_TENS, Math.floor(count / TEN));
  return unit ? `${tens}-${wordOf(EN_UNITS, unit)}` : tens;
}

/** What a French count above sixteen starts with: its word, the word when nothing follows, and how a one (or the
    eleven of seventy-one) joins it. */
interface Head {
  word: string;
  alone: string;
  joinsOne: string;
}

function french(count: number): string {
  if (count < FR_UNITS.length) return wordOf(FR_UNITS, count);
  if (count === HUNDRED) return FR_HUNDRED;
  const score = FR_SCORES.find(({ from }) => count >= from);
  if (score) return frenchAfter(score, count - score.from);
  const tens = wordOf(FR_TENS, Math.floor(count / TEN));
  return frenchAfter({ word: tens, alone: tens, joinsOne: " et " }, count % TEN);
}

/** A French count from its head and what is left after it: "vingt et une", "soixante et onze", "quatre-vingt-une". */
function frenchAfter({ word, alone, joinsOne }: Head, rest: number): string {
  if (rest === 0) return alone;
  const joins = rest === 1 || rest === TEN + 1 ? joinsOne : "-";
  return `${word}${joins}${french(rest)}`;
}

/** A count in words, from zero to IN_WORDS_UP_TO, as each language writes it. */
const SPELLED: Record<Language, (count: number) => string> = { en: english, fr: french };

/** A number in figures, grouped the way the language does, its thousands kept together on one line. */
export function figureIn(language: Language): (amount: number) => string {
  const format = new Intl.NumberFormat(language);
  return (amount) => format.format(amount).replaceAll(/\s/g, "\u00a0");
}

/** A count in a sentence: in words up to IN_WORDS_UP_TO, in figures above. */
export function countIn(language: Language): (amount: number) => string {
  const spelled = SPELLED[language];
  const figure = figureIn(language);
  return (amount) =>
    Number.isInteger(amount) && amount >= 0 && amount <= IN_WORDS_UP_TO
      ? spelled(amount)
      : figure(amount);
}

/** A day, standing alone, and several: French counts "un jour" where it counts commands "une". */
const DAYS: Record<Language, { one: string; many: string }> = {
  en: { one: "a day", many: "days" },
  fr: { one: "un jour", many: "jours" },
};

/** A span of whole days in a sentence, given in milliseconds. */
export function daysIn(language: Language): (milliseconds: number) => string {
  const count = countIn(language);
  const { one, many } = DAYS[language];
  return (milliseconds) => (milliseconds === DAY ? one : `${count(milliseconds / DAY)} ${many}`);
}

/** A sentence that begins with a count (or any word) starts with a capital. */
export const capitalised = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
