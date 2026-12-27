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
/** A character the parser replaces in what it reads: it stands, in what is rendered around it, for what may only be at
    the top level of a text. */
const TOP_ONLY = "\u0000";
/** The level of a heading that begins a part. */
const PART_LEVEL = 2;

/**
 * Refuses the HTML of a text, but for a part that folds. Markdown lets any through, and a page of text must load
 * nothing, run nothing and close none of the boxes it is written in. It is refused as the parser tells it, before it is
 * among what the parser writes: after that, a tag with no end or an end with no tag passes for something else.
 */
function refuseHtml(markdown: string): void {
  let folds = 0;
  // A fold open in a quote or a list and closed outside would be balanced, and cross it; a text is cut at its parts.
  const outside = (held: string) => {
    if (held.includes(TOP_ONLY))
      throw new Error("holds a part, or one that folds, in a quote or a list");
    return held;
  };
  Bun.markdown.render(markdown, {
    blockquote: outside,
    listItem: outside,
    heading(held, { level }) {
      if (level !== PART_LEVEL) return held;
      if (folds > 0) throw new Error(`holds the part ${held} in one that folds`);
      return TOP_ONLY;
    },
    html(block) {
      if (FOLD.test(block)) folds++;
      else if (block === END_OF_FOLD && folds > 0) folds--;
      else throw new Error(`holds HTML that is no part that folds, ${JSON.stringify(block)}`);
      return TOP_ONLY;
    },
  });
  if (folds > 0) throw new Error("holds a part that folds and has no end");
  // The parser tells the blocks alone: what stands in a line is seen by what it writes without it.
  if (Bun.markdown.html(markdown) !== Bun.markdown.html(markdown, { noHtmlSpans: true }))
    throw new Error("holds HTML in a line of its text, or an address between < and >");
}

/** Where its first part begins in a text, and in the HTML the parser makes of one. */
const FIRST_PART = /^## /m;
const FIRST_PART_SHOWN = /^<h2>/m;
const from = (text: string, start: RegExp) => {
  const at = text.search(start);
  return at < 0 ? "" : text.slice(at);
};

/**
 * A text from its first part on: what stands before is not read at all. A README holds there what GitHub alone draws.
 * What follows must be the same without it: it is not when the `## ` found is in a code or a comment of the head, when
 * a part begins otherwise before it, or when a link has its address in the head.
 */
export function fromFirstPart(markdown: string): string {
  const text = from(markdown, FIRST_PART);
  if (Bun.markdown.html(text) !== from(Bun.markdown.html(markdown), FIRST_PART_SHOWN))
    throw new Error("is not the same from its first `## ` on without what stands before");
  return text;
}

/** A text as GitHub shows it, whatever HTML it holds. Rendered at once, before anything reads it: a line of code never
    passes for a heading. Headings named alike are numbered, as GitHub does. */
export function shownOnGitHub(markdown: string): string {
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

/** A text as a page of a site shows it: its HTML is refused, but for a part that folds. */
export function htmlOf(markdown: string): string {
  refuseHtml(markdown);
  return shownOnGitHub(markdown);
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

/** The addresses of the pictures of a page, those for another width or light included: what a test holds to the truth. */
export function picturesIn(html: string): string[] {
  const addresses: string[] = [];
  new HTMLRewriter()
    .on("img, source", {
      element(picture) {
        const others = picture.getAttribute("srcset")?.split(",") ?? [];
        for (const written of [picture.getAttribute("src") ?? "", ...others]) {
          const [address] = written.trim().split(/\s/);
          if (address) addresses.push(address);
        }
      },
    })
    .transform(html);
  return addresses;
}

const PART = /^(?=<h2 id=")/m;
const PART_HEADING = /^<h2 id="([^"]+)">([\s\S]*?)<\/h2>\n/;

interface Section {
  id: string;
  title: string;
  /** What stands below its heading. */
  html: string;
}
/** A page cut at its `## ` headings: what stands before the first, then each. */
export function sectionsOf(html: string): { opening: string; sections: Section[] } {
  const cut = html.split(PART);
  // A text that begins with a part has nothing before it.
  const [opening = "", ...parts] = PART.test(cut[0] ?? "") ? ["", ...cut] : cut;
  const sections = parts.map((part) => {
    const [heading, id, title] = part.match(PART_HEADING) ?? [];
    if (!heading || !id || !title) throw new Error("a heading that is not read");
    // A title is shown in the contents of the page too, where it is itself what leads.
    if (title.includes("<a ")) throw new Error(`the heading ${id} holds a link`);
    return { id, title, html: part.slice(heading.length) };
  });
  return { opening, sections };
}

/** Every block of code of a text, fenced or indented, in a quote, a list or a fold: what a test holds to the truth. */
export function codeBlocks(markdown: string): string[] {
  const found: string[] = [];
  Bun.markdown.render(markdown, {
    code(block) {
      found.push(block);
      return "";
    },
  });
  return found;
}

/** With no markup. */
export const plain = (markdown = ""): string =>
  Bun.markdown.render(markdown).replaceAll("\n", " ").trim();
