// Markdown as HTML, with the names that lead to its headings: a facade over `Bun.markdown`, the one way in.

/** One written on two lines, above `---`, keeps them. */
const HEADING = /<h(\d) id="[^"]*">([\s\S]*?)<\/h\1>/g;

/** What a name keeps of a title, one character at a time; a tag and an entity are read whole, and not kept. */
const NAMED = /<[^>]*>|&#?\w+;|([\p{L}\p{N}_ -])/gu;
/** What GitHub names a heading, so that `#anchor` holds there and on the site: it keeps its accents. */
const nameOf = (title: string) =>
  Array.from(title.toLowerCase().matchAll(NAMED), ([, kept = ""]) => kept)
    .join("")
    .replaceAll(" ", "-");

/** The two blocks of HTML a text may hold, as they are written: what opens a part that folds, and what closes it. */
const FOLD = /^<details>\n<summary>[^<]+<\/summary>\n$/;
const END_OF_FOLD = "</details>\n";
/** Where each part of a text starts in its HTML: at a `## ` heading. */
const PART = /^(?=<h2 id=")/m;
/** How `PART` finds one in a block of HTML, which would then pass for it. */
const WRITTEN_PART = '<h2 id="';

/** A page as what stands before its first part, then all that follows. */
function atFirstPart(html: string): [before: string, parts: string] {
  const first = html.search(PART);
  const at = first < 0 ? html.length : first;
  return [html.slice(0, at), html.slice(at)];
}
/** A character the parser replaces in what it reads: it stands for a block of HTML in what is rendered around it. */
const HTML_BLOCK = "\u0000";

/**
 * Refuses the HTML of a text, but for a part that folds. Markdown lets any through, and a page of text must load
 * nothing, run nothing and close none of the boxes it is written in. It is refused as the parser tells it, before it is
 * among what the parser writes: after that, a tag with no end or an end with no tag passes for something else.
 */
function refuseHtml(markdown: string, partsOnly: boolean): void {
  let read = !partsOnly;
  let folds = 0;
  // A fold open in a quote or a list and closed outside would be balanced, and cross it.
  const outside = (held: string) => {
    if (held.includes(HTML_BLOCK)) throw new Error("holds a part that folds in a quote or a list");
    return held;
  };
  Bun.markdown.render(markdown, {
    heading: (held, { level }) => {
      read ||= level === 2;
      return held;
    },
    blockquote: outside,
    listItem: outside,
    html(block) {
      if (!read) {
        if (block.includes(WRITTEN_PART))
          throw new Error("holds a heading written as HTML before its first part");
        return "";
      }
      if (FOLD.test(block)) folds++;
      else if (block === END_OF_FOLD && folds > 0) folds--;
      else throw new Error(`holds HTML that is no part that folds, ${JSON.stringify(block)}`);
      return HTML_BLOCK;
    },
  });
  if (folds > 0) throw new Error("holds a part that folds and has no end");
  // The parser tells the blocks alone: what stands in a line is seen by what it writes without it.
  const shown = (noHtmlSpans: boolean) => {
    const html = Bun.markdown.html(markdown, { headings: { ids: true }, noHtmlSpans });
    return partsOnly ? atFirstPart(html)[1] : html;
  };
  if (shown(false) !== shown(true))
    throw new Error("holds HTML in a line of its text, or an address between < and >");
}

/**
 * Rendered at once, before anything reads it: a line of code never passes for a heading. Headings named alike are
 * numbered, as GitHub does. A file that gives its `partsOnly` to pages of others has nothing read before its first
 * `## `, which no page shows: a README holds there what GitHub alone draws.
 */
export function htmlOf(markdown: string, partsOnly = false): string {
  refuseHtml(markdown, partsOnly);
  const named = new Map<string, number>();
  const html = Bun.markdown
    .html(markdown, { headings: { ids: true } })
    .replace(HEADING, (_, level: string, title: string) => {
      const name = nameOf(title);
      const before = named.get(name) ?? 0;
      named.set(name, before + 1);
      return `<h${level} id="${before ? `${name}-${before}` : name}">${title}</h${level}>`;
    });
  return partsOnly ? atFirstPart(html)[1] : html;
}

/** The names of the headings of a page, in its order. */
export const headingsOf = (html: string): string[] =>
  [...html.matchAll(HEADING)].map(([heading]) => heading.match(/ id="([^"]*)"/)?.[1] ?? "");

/** The same page, its headings named `names` in their order. */
export function renamed(html: string, names: readonly string[]): string {
  const left = [...names];
  return html.replace(/(<h\d) id="[^"]*"/g, (_, tag) => `${tag} id="${left.shift()}"`);
}

/** The names a page can be led to, in its order. */
export const idsIn = (html: string): string[] =>
  [...html.matchAll(/ id="([^"]+)"/g)].map(([, id = ""]) => id);

const PART_HEADING = /^<h2 id="([^"]+)">([\s\S]*?)<\/h2>\n/;

interface Section {
  id: string;
  title: string;
  /** What stands below its heading. */
  html: string;
}
/** A page cut at its `## ` headings: what stands before the first, then each. */
export function sectionsOf(html: string): { opening: string; sections: Section[] } {
  const [opening, rest] = atFirstPart(html);
  const sections = (rest ? rest.split(PART) : []).map((part) => {
    const [heading, id, title] = part.match(PART_HEADING) ?? [];
    if (!heading || !id || !title) throw new Error("a heading that is not read");
    // A title is shown in the contents of the page too, where it is itself what leads.
    if (title.includes("<a ")) throw new Error(`the heading ${id} holds a link`);
    return { id, title, html: part.slice(heading.length) };
  });
  return { opening, sections };
}

/** With no markup. */
export const plain = (markdown = ""): string =>
  Bun.markdown.render(markdown).replaceAll("\n", " ").trim();
