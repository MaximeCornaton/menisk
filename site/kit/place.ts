// Where the reader is in a page, kept through a change of what stands above it.

/** What the reader reads: the words of the page (`data-written`), not the menus, which may stay on the screen as the
    page goes by. */
const WORDS = "main [data-written]:not(nav) *";

const topOf = (one: Element) => one.getBoundingClientRect().top;

/** The first of them the reader sees, of those that hold no other: it shows under the header. */
function firstSeen(): Element | undefined {
  const header = document.getElementById("top")?.getBoundingClientRect().bottom ?? 0;
  return [...document.querySelectorAll(WORDS)].find(
    (one) => one.childElementCount === 0 && one.getBoundingClientRect().bottom > header,
  );
}

/**
 * Makes `change`, and scrolls the page by as much as it moved what the reader reads. Who is at the top of the page has
 * not begun, and sees it as it opens.
 */
export function inPlace(change: () => void): void {
  const read = scrollY > 0 ? firstSeen() : undefined;
  const before = read && topOf(read);
  change();
  if (read && before !== undefined) scrollBy({ top: topOf(read) - before, behavior: "instant" });
}
