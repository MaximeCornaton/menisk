import { find } from "../kit/dom.ts";
import { column, link, offerLanguages, offerLights } from "../kit/footer.ts";
import { homeOf } from "../kit/header.ts";
import { menu } from "../kit/menu.ts";
import { settle } from "../language.ts";
import { LIGHT } from "../light.ts";
import { DOCS, pageAt } from "../pages.ts";
import { BRANCH, SOURCE } from "../repository.ts";
import { LANGUAGE_CODES, LANGUAGES, type Language, type Words } from "../text/words.ts";

/** Three kinds of link, each in its own column: the home page, the docs, and what is elsewhere. */
function columns(words: Words): HTMLElement[] {
  const { here, home, docs, project, source, releases, licence, security, legal } = words.links;
  const path = homeOf();
  const pages = DOCS.map((doc) => {
    const one = link(words.docs.pages[doc], pageAt(path, doc));
    // On the docs, a link to a doc turns the page in place.
    one.dataset.doc = doc;
    return one;
  });
  return [
    // On the home page these are anchors of the page itself; on a docs page they lead back to it.
    column(
      path ? home : here,
      menu(words.nav, path).map(({ name, href }) => link(name, href)),
    ),
    column(docs, pages),
    column(project, [
      link(source, SOURCE, true),
      link(releases, `${SOURCE}/releases`, true),
      link(licence, `${SOURCE}/blob/${BRANCH}/LICENSE`, true),
      link(security, `${SOURCE}/blob/${BRANCH}/SECURITY.md`, true),
      link(legal, pageAt(path, "legal")),
    ]),
  ];
}

/** `note` is the line under the brand: what the page says of itself. */
export function showFooter(words: Words, note: string, speak: (language: Language) => void): void {
  offerLanguages(LANGUAGE_CODES, LANGUAGES, words.language, settle, speak);
  offerLights(LIGHT, words.lights);
  find("footer-links").replaceChildren(...columns(words));
  find("footer").textContent = note;
}
