// The language of Menisk's site, said by the address and kept for the next visit (kit/language.ts).
import { languagesOf } from "./kit/language.ts";
import { SITE_PAGES } from "./pages.ts";

export const LANGUAGE = languagesOf(SITE_PAGES);
export const { linkTo, cameFromOutside, first, spokenAt, onReturn } = LANGUAGE;
