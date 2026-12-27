// What stands around a doc or a page of text, in its language: the header, the footer and the way home.
import { showHeader } from "../kit/header.ts";
import { linkTo } from "../language.ts";
import { isDoc, type Kind } from "../pages.ts";
import { type Language, wordsIn } from "../text/words.ts";
import { showFooter } from "./footer.ts";

export function showFrame(
  page: Exclude<Kind, "home">,
  language: Language,
  speak: (language: Language) => void,
): void {
  const words = wordsIn(language);
  const home = linkTo("home");
  document.body.dataset.home = home;
  document.body.dataset.page = page;
  for (const brand of document.querySelectorAll("a.brand")) brand.setAttribute("href", home);
  document.documentElement.lang = language;
  showHeader(words.nav, words.menu);
  showFooter(words, isDoc(page) ? words.docs.note : words.legalNote, speak);
}
