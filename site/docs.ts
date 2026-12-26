import { isPlainClick, moveTo } from "./kit/dom.ts";
import { showHeader } from "./kit/header.ts";
import { isLate, ran } from "./kit/script.ts";
import { carry, changer } from "./kit/transition.ts";
import { first, linkTo, spokenAt } from "./language.ts";
import { lightNow, shine } from "./light.ts";
import { DOCS, isDoc, PAGES, type Page, pageOf } from "./pages.ts";
import { showDoc } from "./sections/contents.ts";
import { drawCrest } from "./sections/crest.ts";
import { showFooter } from "./sections/footer.ts";
import { type Language, wordsIn } from "./text/words.ts";

// One shell for every page written in blocks: the docs, and the legal page.
const body = document.body;
let page: Page = PAGES.find((one) => one === body.dataset.page) ?? "usage";
let language: Language = first();

/** Draws the page asked for, in the language asked for. */
function draw(): void {
  const words = wordsIn(language);
  const home = linkTo("home");
  body.dataset.home = home;
  body.dataset.page = page;
  for (const brand of document.querySelectorAll("a.brand")) brand.setAttribute("href", home);
  document.documentElement.lang = language;
  showHeader(words.nav, words.menu);
  showDoc(words, page);
  showFooter(words, isDoc(page) ? words.docs.note : words.legalNote, speak);
}

function speak(chosen: Language): void {
  language = chosen;
  draw();
}

/** The change of one doc for the other (page.css, `data-change="doc"`). */
const turn = changer<"doc">();

/**
 * To a page and a language without leaving the page. From one doc to the other the band stays and the body slides the
 * way the reader goes; the same page in another language is drawn in place, where the reader is. What is asked is noted
 * at once and drawn when the change is made: a second step taken meanwhile is compared with the first, not with what is
 * still on the screen.
 */
function go(next: Page, spoken: Language): void {
  const turns = next !== page;
  if (!turns && spoken === language) return;
  // Only a doc turns into another: the order is the one of their switch.
  const order: readonly Page[] = DOCS;
  const forward = order.indexOf(next) > order.indexOf(page);
  page = next;
  language = spoken;
  const doChange = () => {
    draw();
    if (turns) scrollTo({ top: 0, behavior: "instant" });
  };
  void turn(turns ? "doc" : "language", doChange, { direction: forward ? "forward" : "back" });
}

// Only a doc turns into another in place: from the legal page, a link to a doc is a change of page like any other.
document.addEventListener("click", (event) => {
  const link =
    event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[data-doc]") : null;
  const next = DOCS.find((one) => one === link?.dataset.doc);
  if (!isDoc(page) || !next || !isPlainClick(event)) return;
  event.preventDefault();
  if (next === page) return;
  moveTo("push", linkTo(next), "");
  go(next, spokenAt(language));
});
// The language follows the address on every page of this shell; only from one doc to another is there a turn.
addEventListener("popstate", () => {
  const next = pageOf(location.pathname);
  go(isDoc(page) && next && isDoc(next) ? next : page, spokenAt(language));
});

shine(lightNow());
drawCrest();
carry("docs-crest");
draw();
// What is drawn takes the place of what the HTML held: the section of the address is reached again, before the page is
// shown. The id of a section is written the same in an address.
if (location.hash && !isLate())
  document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "instant" });
ran();
