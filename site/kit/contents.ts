// The contents of a page beside its text: the part being read is marked in the rail (`#docs-rail`, one link for each
// `section.part` of `#docs-text`, found by its `#id`), and its link fills as the reader goes down it.
import { find, markCurrent, readingLine, whenScrolled } from "./dom.ts";

/** The least a link of the part being read is filled: it shows which one it is from the start of the part. */
const LEAST_READ = 0.04;

/** Marks the part being read now. */
export function markContents(): void {
  const line = readingLine();
  const parts = [...find("docs-text").querySelectorAll<HTMLElement>("section.part")];
  const current = parts.findLast((part) => part.getBoundingClientRect().top <= line) ?? parts[0];
  for (const link of find("docs-rail").querySelectorAll<HTMLAnchorElement>("a")) {
    const part = parts.find((one) => link.getAttribute("href") === `#${one.id}`);
    if (!part) continue;
    const box = part.getBoundingClientRect();
    const read =
      part === current ? Math.min(1, Math.max(LEAST_READ, (line - box.top) / box.height)) : 0;
    link.style.setProperty("--read", String(read));
    markCurrent(link, part === current ? "location" : undefined);
  }
}

/** Marks it once the page is laid out; scrolling is followed from the moment this file is loaded. */
export const askContents = whenScrolled(markContents);
