// A page written in blocks (a doc, or the legal page) in one language: what its script draws, and what the build writes
// into its HTML.
import { showHeader } from "./kit/header.ts";
import { linkTo } from "./language.ts";
import { isDoc, type Page } from "./pages.ts";
import { showDoc } from "./sections/contents.ts";
import { showFooter } from "./sections/footer.ts";
import { type Language, wordsIn } from "./text/words.ts";

/** Draws the page asked for, in the language asked for; `speak` is what a switch of language asks. */
export function drawDoc(page: Page, language: Language, speak: (chosen: Language) => void): void {
  const words = wordsIn(language);
  const home = linkTo("home");
  document.body.dataset.home = home;
  document.body.dataset.page = page;
  for (const brand of document.querySelectorAll("a.brand")) brand.setAttribute("href", home);
  document.documentElement.lang = language;
  showHeader(words.nav, words.menu);
  showDoc(words, page);
  showFooter(words, isDoc(page) ? words.docs.note : words.legalNote, speak);
}
