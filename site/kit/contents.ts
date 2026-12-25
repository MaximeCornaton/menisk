// The contents of a page beside its text: the part being read is marked in the rail (`#docs-rail`, one link for each
// `section.part` of `#docs-text`, in their order), and its link fills as the reader goes down it.
import { find, readingLine, whenScrolled } from "./dom.ts";

/** The least a link of the part being read is filled: it shows which one it is from the start of the part. */
const LEAST_READ = 0.04;

/** Marks the part being read now; scrolling is followed from the moment this file is loaded. */
export function markContents(): void {
  const line = readingLine();
  const parts = [...find("docs-text").querySelectorAll<HTMLElement>("section.part")];
  const links = [...find("docs-rail").querySelectorAll<HTMLAnchorElement>("a")];
  const current = parts.findLast((part) => part.getBoundingClientRect().top <= line) ?? parts[0];
  parts.forEach((part, index) => {
    const link = links[index];
    if (!link) return;
    const box = part.getBoundingClientRect();
    const read =
      part === current ? Math.min(1, Math.max(LEAST_READ, (line - box.top) / box.height)) : 0;
    link.style.setProperty("--read", String(read));
    link.toggleAttribute("aria-current", part === current);
  });
}

whenScrolled(markContents);
