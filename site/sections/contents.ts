import { find, make, outside, readingLine, whenScrolled } from "../dom.ts";
import { BRANCH, SOURCE } from "../repository.ts";
import { docIn, PAGES, type Page, SLUGS } from "../text/docs/index.ts";
import type { Words } from "../text/words.ts";
import { drawSection, inline } from "./blocks.ts";

/** The plain version of each doc, for GitHub. The legal page has none: it is written for the site only. */
const FILES: Partial<Record<Page, string>> = {
  usage: "docs/usage.md",
  architecture: "docs/architecture.md",
};

/** Where the page of a doc is, from the folder that holds the docs: the user guide is that folder itself. */
export const addressOf = (root: string, page: Page) =>
  SLUGS[page] ? `${root}${SLUGS[page]}/` : root;

/** The doc of this page in the language of the page: the band, the contents and the text. `root` is the folder of the docs. */
export function showDoc(words: Words, page: Page, root: string): void {
  const doc = docIn(words.language, page);
  document.title = `${doc.title} · Menisk`;
  find("docs-opening").replaceChildren(make("h1", doc.title), make("p", ...inline(doc.lead)));

  find("docs-switch").replaceChildren(
    ...PAGES.map((one) => {
      const link = make("a", words.docs.pages[one]);
      link.setAttribute("href", addressOf(root, one));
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
