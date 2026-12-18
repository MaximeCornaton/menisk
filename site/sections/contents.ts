import { find, readingLine, whenScrolled } from "../dom.ts";
import type { Words } from "../text/words.ts";

/** The width from which the contents stand beside the text: page.css says the same. */
const BESIDE = "(min-width: 1121px)";

/** What around the text speaks the language of the page: the switch between docs, the contents, the edit link. */
export function showContents(words: Words): void {
  const { pages, contents, edit } = words.docs;
  for (const link of find("docs-switch").querySelectorAll<HTMLElement>("a"))
    link.textContent = pages[link.dataset.page as keyof typeof pages] ?? "";
  find("docs-toc").querySelector("summary")?.replaceChildren(contents);
  find("docs-edit").textContent = edit;
  place();
  follow();
}

/** Beside the text the contents are always open; above it, they fold away until the reader asks. */
function place(): void {
  (find("docs-toc") as HTMLDetailsElement).open = matchMedia(BESIDE).matches;
}

/** The part of the text being read is marked in the contents. */
function follow(): void {
  const line = readingLine();
  const headings = [...find("docs-text").querySelectorAll<HTMLElement>("h2[id], h3[id]")];
  const current = headings.findLast((heading) => heading.getBoundingClientRect().top <= line);
  for (const link of find("docs-toc").querySelectorAll<HTMLAnchorElement>("a")) {
    link.toggleAttribute("aria-current", link.hash.slice(1) === current?.id);
  }
}

whenScrolled(follow);
matchMedia(BESIDE).addEventListener("change", place);
