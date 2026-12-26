import { askContents } from "../kit/contents.ts";
import { find, make, markCurrent, outside } from "../kit/dom.ts";
import { linkTo } from "../language.ts";
import { DOCS, type DocPage } from "../pages.ts";
import { BRANCH, SOURCE } from "../repository.ts";
import { docIn } from "../text/docs/index.ts";
import type { Words } from "../text/words.ts";
import { drawSection, inline } from "./blocks.ts";

/** The plain version of each doc, for GitHub. */
const FILES: Record<DocPage, string> = {
  usage: "docs/usage.md",
  architecture: "docs/architecture.md",
};

/** The text of this page in the language of the page: the band, the contents and the parts. */
export function showDoc(words: Words, page: DocPage): void {
  const doc = docIn(words.language, page);
  document.title = `${doc.title} · Menisk`;
  find("docs-opening").replaceChildren(make("h1", doc.title), make("p", ...inline(doc.lead)));

  find("docs-switch").replaceChildren(
    ...DOCS.map((one) => {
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

  const edit = outside(words.docs.edit, `${SOURCE}/blob/${BRANCH}/${FILES[page]}`);
  edit.id = "docs-edit";
  find("docs-text").replaceChildren(...doc.sections.map((one) => drawSection(one, words)), edit);
  askContents();
}
