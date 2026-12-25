import { find, make, outside, readingLine, whenScrolled } from "../kit/dom.ts";
import { DOCS, homeFrom, isDoc, type Page, pageAt } from "../pages.ts";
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
      link.setAttribute("href", pageAt(homeFrom(page), one));
      link.dataset.doc = one;
      if (one === page) link.setAttribute("aria-current", "page");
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
  follow();
}

/** The part being read is marked in the rail, and its link fills as the reader goes down it. */
function follow(): void {
  const line = readingLine();
  const parts = [...find("docs-text").querySelectorAll<HTMLElement>("section.part")];
  const links = [...find("docs-rail").querySelectorAll<HTMLAnchorElement>("a")];
  const current = parts.findLast((part) => part.getBoundingClientRect().top <= line) ?? parts[0];
  parts.forEach((part, index) => {
    const link = links[index];
    if (!link) return;
    const box = part.getBoundingClientRect();
    const read = part === current ? Math.min(1, Math.max(0.04, (line - box.top) / box.height)) : 0;
    link.style.setProperty("--read", String(read));
    link.toggleAttribute("aria-current", part === current);
  });
}

whenScrolled(follow);
