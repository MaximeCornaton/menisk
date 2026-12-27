// Markdown as HTML, with the names that lead to its headings: a facade over `Bun.markdown`, the one way in.

const HEADING = /<h(\d) id="[^"]*">(.*?)<\/h\1>/g;

/** What GitHub names a heading, so that `#anchor` holds there and on the site: it keeps its accents. */
const nameOf = (title: string) =>
  title
    .replace(/<[^>]*>|&#?\w+;/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_ -]/gu, "")
    .replaceAll(" ", "-");

/** Rendered at once, before anything reads it: a line of code never passes for a heading. Headings named alike are
    numbered, as GitHub does. */
export function htmlOf(markdown: string): string {
  const named = new Map<string, number>();
  return Bun.markdown
    .html(markdown, { headings: { ids: true } })
    .replace(HEADING, (_, level: string, title: string) => {
      const name = nameOf(title);
      const before = named.get(name) ?? 0;
      named.set(name, before + 1);
      return `<h${level} id="${before ? `${name}-${before}` : name}">${title}</h${level}>`;
    });
}

/** The names of the headings of a page, in its order. */
export const headingsOf = (html: string): string[] =>
  [...html.matchAll(HEADING)].map(([heading]) => heading.match(/ id="([^"]*)"/)?.[1] ?? "");

/** The names a page can be led to, in its order. */
export const idsIn = (html: string): string[] =>
  [...html.matchAll(/ id="([^"]+)"/g)].map(([, id = ""]) => id);

const PART = /^(?=<h2 id=")/m;
const PART_HEADING = /^<h2 id="([^"]+)">(.*)<\/h2>\n/;

export interface Section {
  id: string;
  title: string;
  /** What stands below its heading. */
  html: string;
}
/** A page cut at its `## ` headings: what stands before the first, then each. */
export function sectionsOf(html: string): { opening: string; sections: Section[] } {
  const [opening = "", ...parts] = html.split(PART);
  const sections = parts.map((part) => {
    const [heading, id, title] = part.match(PART_HEADING) ?? [];
    if (!heading || !id || !title) throw new Error("a heading that is not read");
    return { id, title, html: part.slice(heading.length) };
  });
  return { opening, sections };
}

/** With no markup. */
export const plain = (markdown = ""): string =>
  Bun.markdown.render(markdown).replaceAll("\n", " ").trim();
