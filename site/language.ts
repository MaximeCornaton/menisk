// The language of Menisk's site, said by the address and kept for the next visit (kit/language.ts).
import { STORE } from "./kept.ts";
import { languagesOf } from "./kit/language.ts";
import { SITE_PAGES } from "./pages.ts";

export const LANGUAGE = languagesOf({ pages: SITE_PAGES, store: STORE });
export const { linkTo, cameFromOutside, first, spokenAt, onReturn } = LANGUAGE;
