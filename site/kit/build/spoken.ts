// The languages that the texts of a site are written in, and what a page of text asks of each: how it writes a number,
// and what it calls a remark. Every site of the kit reads it here.
import type { Tone } from "../tones.ts";
import type { Signs } from "./translation.ts";

/** How each writes a number: what groups its thousands, and what stands before its decimals. */
export const NUMBERS = {
  en: { group: ",", decimal: "." },
  // A version keeps its stop in French.
  fr: { group: " \u00a0\u202f", decimal: ",." },
} satisfies Record<string, Signs>;

export type Spoken = keyof typeof NUMBERS;

/** What the box of a remark is headed, by its kind (`> [!NOTE]`). */
export const TONE_NAMES: Record<Spoken, Record<Tone, string>> = {
  en: { note: "Note", tip: "Tip", important: "Important", warning: "Warning" },
  fr: { note: "Note", tip: "Astuce", important: "Important", warning: "Attention" },
};
