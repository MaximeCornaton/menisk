import { markContents } from "../kit/contents.ts";
import { find, make, markCurrent, outside } from "../kit/dom.ts";
import { linkTo } from "../language.ts";
import { DOCS, isDoc, type Page } from "../pages.ts";
import { BRANCH, SOURCE } from "../repository.ts";
import { docIn } from "../text/docs/index.ts";
import type { Words } from "../text/words.ts";
import { drawSection, inline } from "./blocks.ts";

/** The plain version of each doc, for GitHub. The legal page has none: it is written for the site only. */
const FILES: Partial<Record<Page, string>> = {
  usage: "docs/usage.md",
  architecture: "docs/architecture.md",
};

/** The text of this page in the language of the page: the band, the contents and the parts. */
export function showDoc(words: Words, page: Page): void {
  const doc = docIn(words.language, page);
  document.title = `${doc.title} · Menisk`;
  find("docs-opening").replaceChildren(make("h1", doc.title), make("p", ...inline(doc.lead)));

  // The switch and the glass are the docs': a page that is not one of them has neither.
  const docs = isDoc(page) ? DOCS : [];
  for (const id of ["docs-switch", "docs-crest"])
    find(id).toggleAttribute("hidden", docs.length === 0);
  find("docs-switch").replaceChildren(
    ...docs.map((one) => {
      const link = make("a", words.docs.pages[one]);
      link.setAttribute("href", linkTo(one));
      link.dataset.doc = one;
      markCurrent(link, one === page ? "page" : undefined);
      return link;
    }),
  );

  const rail = find("docs-rail");
  rail.setAttribute("aria-label", words.docs.contents);
  rail.replaceChildren(
    ...doc.sections.map(({ id, short }) => {
      const link = make("a", short);
      link.setAttribute("href", `#${id}`);
      return link;
    }),
  );

  const file = FILES[page];
  const edit = file ? [outside(words.docs.edit, `${SOURCE}/blob/${BRANCH}/${file}`)] : [];
  if (edit[0]) edit[0].id = "docs-edit";
  find("docs-text").replaceChildren(...doc.sections.map((one) => drawSection(one, words)), ...edit);
  markContents();
}
