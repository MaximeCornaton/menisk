import { moveTo, pageAnswers } from "./kit/dom.ts";
import { followLight } from "./kit/footer.ts";
import { isLate, ran } from "./kit/script.ts";
import { carry, changer } from "./kit/transition.ts";
import { first, linkTo, spokenAt } from "./language.ts";
import { DOCS, type DocPage, isDoc, pageOf } from "./pages.ts";
import { showDoc } from "./sections/contents.ts";
import { drawCrest } from "./sections/crest.ts";
import { showFrame } from "./sections/frame.ts";
import { type Language, wordsIn } from "./text/words.ts";

// The shell of the docs: the text of each is written in blocks.
let page: DocPage = DOCS.find((one) => one === document.body.dataset.page) ?? "usage";
let language: Language = first();

/** Draws the doc asked for, in the language asked for. */
function draw(): void {
  showFrame(page, language, speak);
  showDoc(wordsIn(language), page);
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
function go(next: DocPage, spoken: Language): void {
  const turns = next !== page;
  if (!turns && spoken === language) return;
  // The order of the docs is the one of their switch.
  const forward = DOCS.indexOf(next) > DOCS.indexOf(page);
  page = next;
  language = spoken;
  const doChange = () => {
    draw();
    if (turns) scrollTo({ top: 0, behavior: "instant" });
  };
  void turn(turns ? "doc" : "language", doChange, { direction: forward ? "forward" : "back" });
}

document.addEventListener("click", (event) => {
  const link =
    event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[data-doc]") : null;
  const next = DOCS.find((one) => one === link?.dataset.doc);
  if (!next || !pageAnswers(event)) return;
  event.preventDefault();
  if (next === page) return;
  moveTo("push", linkTo(next), "");
  go(next, spokenAt(language));
});
// The language follows the address; an address of another doc turns to it.
addEventListener("popstate", () => {
  const next = pageOf(location.pathname);
  go(next && isDoc(next) ? next : page, spokenAt(language));
});

followLight();
drawCrest();
carry("docs-crest");
draw();
// What is drawn takes the place of what the HTML held: the section of the address is reached again, before the page is
// shown. The id of a section is written the same in an address.
if (location.hash && !isLate())
  document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "instant" });
ran();
