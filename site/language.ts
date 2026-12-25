// The language of Menisk's site, said by the address and kept for the next visit (kit/language.ts).
import { STORE } from "./kept.ts";
import { languagesOf } from "./kit/language.ts";
import { homePathOf } from "./pages.ts";
import { DEFAULT_LANGUAGE, LANGUAGE_CODES } from "./text/words.ts";

export const LANGUAGE = languagesOf({
  codes: LANGUAGE_CODES,
  defaultLanguage: DEFAULT_LANGUAGE,
  store: STORE,
  homeOf: homePathOf,
});
export const { addressIn, first, spokenAt, onReturn } = LANGUAGE;
