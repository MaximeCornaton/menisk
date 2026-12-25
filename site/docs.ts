import { showHeader } from "./kit/header.ts";
import { carry, changer } from "./kit/transition.ts";
import { first, settle } from "./language.ts";
import { lightNow, shine } from "./light.ts";
import {
  DOCS,
  type DocPage,
  homeFrom,
  isDoc,
  isWritten,
  PAGES,
  type Page,
  pageAt,
  pageOf,
} from "./pages.ts";
import { showDoc } from "./sections/contents.ts";
import { drawCrest } from "./sections/crest.ts";
import { showFooter } from "./sections/footer.ts";
import { type Language, wordsIn } from "./text/words.ts";

// One shell for every page written in blocks: the docs, and the legal page.
const body = document.body;
let page: Page = PAGES.find((one) => one === body.dataset.page) ?? "usage";
let language: Language = first();

function speak(chosen: Language): void {
  language = chosen;
  const words = wordsIn(chosen);
  // The way to the home page depends on the page: a doc may be one folder deeper than the other.
  const home = homeFrom(page);
  body.dataset.home = home;
  body.dataset.page = page;
  for (const brand of document.querySelectorAll("a.brand")) brand.setAttribute("href", home);
  document.documentElement.lang = chosen;
  showHeader(words.nav);
  showDoc(words, page);
  showFooter(words, isDoc(page) ? words.docs.note : words.legalNote, (next) => {
    settle(next);
    speak(next);
  });
}

/** The change of one doc for the other (page.css, `data-change="doc"`). */
const turn = changer<"doc">();

/** From one doc to the other without leaving the page: the band stays, the body slides the way the reader goes. */
function go(from: DocPage, next: DocPage, push: boolean): void {
  if (next === from) return;
  const forward = DOCS.indexOf(next) > DOCS.indexOf(from);
  if (push) history.pushState(null, "", pageAt(homeFrom(from), next));
  const doChange = () => {
    page = next;
    speak(language);
    scrollTo({ top: 0, behavior: "instant" });
  };
  void turn("doc", doChange, { direction: forward ? "forward" : "back" });
}

// Only a doc turns into another in place: from the legal page, a link to a doc is a change of page like any other.
document.addEventListener("click", (event) => {
  const link =
    event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[data-doc]") : null;
  const next = DOCS.find((one) => one === link?.dataset.doc);
  if (
    !isDoc(page) ||
    !next ||
    event.button ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  go(page, next, true);
});
addEventListener("popstate", () => {
  const next = pageOf(location.pathname);
  if (next && isDoc(next) && isDoc(page)) go(page, next, false);
});

shine(lightNow());
drawCrest();
carry("docs-crest", isWritten);
speak(language);
// The text is drawn by this page, so the address of a section is followed once it is there.
if (location.hash)
  document
    .getElementById(decodeURIComponent(location.hash.slice(1)))
    ?.scrollIntoView({ behavior: "instant" });
