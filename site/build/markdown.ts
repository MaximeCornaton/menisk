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
  html: string;
  contents: Heading[];
}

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

const text = (html: string) => html.replace(/<[^>]+>/g, "");

export function renderDoc(doc: Doc, markdown: string, exists: (path: string) => boolean): Rendered {
  let html = Bun.markdown.html(markdown, { headings: { ids: true } });
  html = html.replace(
    /<a href="([^"]*)">/g,
    (_, href: string) => `<a href="${address(href, doc, exists)}">`,
  );

  const contents: Heading[] = [];
  const titles: string[] = [];
  html = html.replace(
    /<h([1-3]) id="([^"]+)">(.*?)<\/h\1>/g,
    (_, level: string, id: string, inner: string) => {
      if (level === "1") titles.push(text(inner));
      else contents.push({ level: Number(level) as 2 | 3, id, html: inner });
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
  return { title, html, contents };
}
