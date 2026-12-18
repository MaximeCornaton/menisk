// Turns one of the docs into what a page of the site holds. The markdown stays the only text: nothing of it is
// written twice. It reads no file: the build gives it the text and a way to ask whether a path exists.
import { dirname, join, normalize } from "node:path/posix";
import { BRANCH, SOURCE } from "../repository.ts";
import { DOCS, type Doc, folderOf, HOME } from "./docs.ts";

export interface Heading {
  level: 2 | 3;
  id: string;
  /** What the heading says, as HTML (it may hold a `code`). */
  html: string;
}

export interface Rendered {
  title: string;
  /** What opens the page: its title and the sentence under it, shown in the band at the top. */
  intro: string;
  html: string;
  contents: Heading[];
}

/** The kinds of box GitHub draws for `> [!NOTE]`, and the name each shows. */
const CALLOUTS = {
  NOTE: "Note",
  TIP: "Tip",
  IMPORTANT: "Important",
  WARNING: "Warning",
  CAUTION: "Caution",
} as const;

const OUTSIDE = /^[a-z][a-z0-9+.-]*:/i;

/** Where a link of a doc goes on the site: another doc is a page, any other file is on GitHub. */
function address(href: string, from: Doc, exists: (path: string) => boolean): string {
  if (href.startsWith("#") || OUTSIDE.test(href)) return href;
  const [path = "", hash] = href.split("#");
  const target = normalize(join(dirname(from.file), path));
  if (target.startsWith("..") || !exists(target))
    throw new Error(`${from.file} links to ${href}, which is not in the repository`);
  const tail = hash === undefined ? "" : `#${hash}`;
  const doc = DOCS.find((one) => one.file === target);
  if (doc) return `${HOME}${folderOf(doc)}/${tail}`;
  const kind = path.endsWith("/") ? "tree" : "blob";
  return `${SOURCE}/${kind}/${BRANCH}/${target}${tail}`;
}

/** A picture of the docs folder is served beside the pages; any other one has no place on the site. */
function source(src: string, from: Doc, exists: (path: string) => boolean): string {
  const target = normalize(join(dirname(from.file), src));
  if (!target.startsWith("docs/") || !exists(target))
    throw new Error(`${from.file} shows ${src}, which is not a file of docs/`);
  return `${HOME}${target}`;
}

const text = (html: string) => html.replace(/<[^>]+>/g, "");

export function renderDoc(doc: Doc, markdown: string, exists: (path: string) => boolean): Rendered {
  let html = Bun.markdown.html(markdown, { headings: { ids: true } });
  html = html.replace(/<a href="([^"]*)">/g, (_, href: string) => {
    const to = address(href, doc, exists);
    return OUTSIDE.test(to) ? `<a class="external" href="${to}">` : `<a href="${to}">`;
  });
  html = html.replace(
    /<img src="([^"]*)"/g,
    (_, src: string) => `<img loading="lazy" src="${source(src, doc, exists)}"`,
  );
  // GitHub draws `> [!NOTE]` as a box; any other quote stays a quote.
  html = html.replace(
    /<blockquote>\n<p>\[!([A-Z]+)\]\n?([\s\S]*?)<\/blockquote>/g,
    (_, kind: string, rest: string) => {
      const name = CALLOUTS[kind as keyof typeof CALLOUTS];
      if (!name) throw new Error(`${doc.file} has a box of unknown kind [!${kind}]`);
      return `<div class="callout ${kind.toLowerCase()}"><p class="callout-title">${name}</p><p>${rest.trimEnd().replace(/\n$/, "")}</div>`;
    },
  );

  const contents: Heading[] = [];
  const titles: string[] = [];
  html = html.replace(
    /<h([1-3]) id="([^"]+)">(.*?)<\/h\1>/g,
    (_, level: string, id: string, inner: string) => {
      if (level === "1") titles.push(text(inner));
      else contents.push({ level: Number(level) as 2 | 3, id, html: inner });
      if (level === "1") return `<h1 id="${id}">${inner}</h1>`;
      // After the words, so that it never moves them.
      const anchor = `<a class="anchor" href="#${id}" aria-label="Link to this section">#</a>`;
      return `<h${level} id="${id}">${inner}${anchor}</h${level}>`;
    },
  );
  const [title, ...others] = titles;
  if (title === undefined || others.length)
    throw new Error(`${doc.file} needs exactly one # title`);

  // A long table scrolls inside its own box, and a block of code inside its own: never the page.
  html = html
    .replaceAll("<table>", '<div class="table"><table>')
    .replaceAll("</table>", "</table></div>")
    .replaceAll("<pre>", '<pre tabindex="0">');
  // The title and the sentence under it open the page in a band of their own.
  const opening = /^(<h1 [\s\S]*?<\/h1>)\n(<p>[\s\S]*?<\/p>)\n/.exec(html);
  if (!opening) throw new Error(`${doc.file} needs a sentence under its title`);
  return {
    title,
    intro: `${opening[1]}${opening[2]}`,
    html: html.slice(opening[0].length),
    contents,
  };
}
