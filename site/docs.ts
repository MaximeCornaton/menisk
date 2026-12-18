import { settle } from "./language.ts";
import { lightNow, shine } from "./light.ts";
import { addressOf, showDoc } from "./sections/contents.ts";
import { drawCrest } from "./sections/crest.ts";
import { showFooter } from "./sections/footer.ts";
import { showHeader } from "./sections/header.ts";
import { PAGES, type Page, SLUGS } from "./text/docs/index.ts";
import { firstLanguage, type Language, wordsIn } from "./text/words.ts";
import { carryGlass, change } from "./transition.ts";

const body = document.body;
let page: Page = PAGES.find((one) => one === body.dataset.page) ?? "usage";
let language: Language = firstLanguage();
/** The two docs share one shell: this is the folder of the docs, and the way from it to the home page. */
const SUBPAGES = PAGES.map((one) => SLUGS[one]).filter(Boolean);
const root = () =>
  location.pathname.replace(new RegExp(`(${SUBPAGES.join("|")})/?$`), "").replace(/\/?$/, "/");
const HOME = (body.dataset.home ?? "").slice(page === "usage" ? 0 : 3);

function speak(chosen: Language): void {
  language = chosen;
  const words = wordsIn(chosen);
  // The way to the home page depends on the page: one folder more for the architecture.
  body.dataset.home = page === "usage" ? HOME : `../${HOME}`;
  body.dataset.page = page;
  document.documentElement.lang = chosen;
  showHeader(words);
  showDoc(words, page, root());
  showFooter(words, words.docs.note, (next) => {
    settle(next);
    speak(next);
  });
}

/** From one doc to the other without leaving the page: the band stays, the body slides the way the reader goes. */
function go(next: Page, push: boolean): void {
  if (next === page) return;
  const forward = PAGES.indexOf(next) > PAGES.indexOf(page);
  if (push) history.pushState(null, "", addressOf(root(), next));
  const doChange = () => {
    page = next;
    speak(language);
    scrollTo({ top: 0, behavior: "instant" });
  };
  void change("doc", doChange, { direction: forward ? "forward" : "back" });
}

document.addEventListener("click", (event) => {
  const link = (event.target as Element).closest<HTMLAnchorElement>("a[data-doc]");
  const next = PAGES.find((one) => one === link?.dataset.doc);
  if (
    !link ||
    !next ||
    event.button ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  go(next, true);
});
addEventListener("popstate", () => {
  const next = PAGES.find(
    (one) => SLUGS[one] && new RegExp(`${SLUGS[one]}/?$`).test(location.pathname),
  );
  go(next ?? "usage", false);
});

shine(lightNow());
drawCrest();
carryGlass("docs-crest");
speak(language);
// The text is drawn by this page, so the address of a section is followed once it is there.
if (location.hash)
  document
    .getElementById(decodeURIComponent(location.hash.slice(1)))
    ?.scrollIntoView({ behavior: "instant" });
