// The pages of text of a site, made from the Markdown of its repository: a text has one home, which GitHub and the site
// both show. A pipeline: the files are gathered in a language, each is cut at its `## ` headings, each part is drawn by
// the passes, and the links are led. The manifest of the site says which parts a page is made of.
import { posix } from "node:path";
import { leaving } from "../dom.ts";
import { plain } from "./markdown.ts";
import { type Pass, type PassWords, passed } from "./passes/run.ts";
import type { Read, Text, TextsIn } from "./translation.ts";

/** One part of a page: a file, and the id of a `## ` heading in it. */
type Part = readonly [file: string, id: string];
export interface Source {
  /** Its title and its opening are those of the page. */
  file: string;
  /** In the order of the page; all those of the file when it says none. */
  parts?: readonly Part[];
}

export interface TextPart {
  id: string;
  title: string;
  html: string;
}
export interface TextPage {
  title: string;
  /** The first sentence of its text, with no markup. */
  description: string;
  /** What stands before the first part, the title included. */
  opening: string;
  parts: readonly TextPart[];
}

/** Where the files and the pages are: what the pipeline asks of a site. */
export interface Ways<Kind extends string> {
  read: Read;
  page(kind: Kind): string;
  /** Where to read a file that no page is made of. */
  file(path: string): string;
  /** Where the site is served: a whole address outside it leaves the site. */
  site: string;
}

export interface TextSite<Kind extends string, Code extends string> {
  manifest: Record<Kind, Source>;
  textsIn: TextsIn<Code>;
  /** What draws the shapes of a part, in order. */
  passes: readonly Pass[];
}

const PART = /^(?=<h2 id=")/m;
const HEADING = /^<h2 id="([^"]+)">(.*)<\/h2>\n/;
const WHOLE = /^[a-z]+:/;
/** What a page of results has the room to show. */
const FIRST_SENTENCE = /^.*?\.(?= |$)/;
const PICTURE = /<img[\s>]/;

const idsIn = (html: string) => [...html.matchAll(/ id="([^"]+)"/g)].map(([, id = ""]) => id);

export function textPages<Kind extends string, Code extends string>({
  manifest,
  textsIn,
  passes,
}: TextSite<Kind, Code>) {
  const isKind = (name: string): name is Kind => Object.hasOwn(manifest, name);
  const kinds: readonly Kind[] = Object.keys(manifest).filter(isKind);
  const files = [
    ...new Set(
      kinds.flatMap((kind) => {
        const { file, parts = [] } = manifest[kind];
        return [file, ...parts.map(([one]) => one)];
      }),
    ),
  ];

  /** A file, cut at its `## ` headings, each piece drawn. */
  function cut(path: string, { markdown, html }: Text, words: PassWords) {
    if (PICTURE.test(html)) throw new Error(`${path} holds a picture: a page of text has none`);
    function drawn(piece: string, where: string): string {
      try {
        return passed(piece, passes, words);
      } catch (cause) {
        const why = cause instanceof Error ? cause.message : String(cause);
        throw new Error(`${path}, ${where}: ${why}`, { cause });
      }
    }
    const [opening = "", ...parts] = html.split(PART);
    const [title, description] = markdown.split("\n\n");
    return {
      title: plain(title?.replace(/^# /, "")),
      description: plain(description).match(FIRST_SENTENCE)?.[0] ?? "",
      opening: drawn(opening, "opening"),
      parts: parts.map((part): TextPart => {
        const [heading, id, title] = part.match(HEADING) ?? [];
        if (!heading || !id || !title) throw new Error(`${path} has a heading that is not read`);
        // The part takes the name of its heading: it is what a link leads to and what the rail follows.
        const html = `<h2>${title}</h2>\n${part.slice(heading.length)}`;
        return { id, title, html: drawn(html, `part ${id}`) };
      }),
    };
  }

  /** The pages of the manifest, with no link followed yet. */
  function gathered(texts: ReadonlyMap<string, Text>, words: PassWords) {
    const read = new Map([...texts].map(([path, text]) => [path, cut(path, text, words)]));
    function fileOf(path: string) {
      const file = read.get(path);
      if (!file) throw new Error(`${path} is not read`);
      return file;
    }
    function partOf([path, id]: Part) {
      const part = fileOf(path).parts.find((one) => one.id === id);
      if (!part) throw new Error(`${path} has no part ${id}`);
      return { ...part, from: path };
    }
    return kinds.map((kind) => {
      const { file, parts } = manifest[kind];
      const { parts: own, ...top } = fileOf(file);
      if (!top.title || !top.description)
        throw new Error(`${file} does not begin with a title and a text`);
      const taken = parts ?? own.map(({ id }): Part => [file, id]);
      return { ...top, kind, file, parts: taken.map(partOf) };
    });
  }

  /** Every page of text in a language. A link to what one of them holds goes there, any other to the file itself. */
  return async function pagesIn(
    language: Code,
    ways: Ways<Kind>,
    words: PassWords,
  ): Promise<ReadonlyMap<Kind, TextPage>> {
    const pages = gathered(await textsIn(language, files, ways.read), words);
    type Gathered = (typeof pages)[number];

    const idsOf = ({ parts }: Gathered, from: string) =>
      parts.filter((part) => part.from === from).flatMap(({ id, html }) => [id, ...idsIn(html)]);

    function wayTo(link: string, from: string, on: Gathered): string {
      if (WHOLE.test(link)) return link;
      const [target = "", id = ""] = link.split("#");
      const path = target ? posix.join(posix.dirname(from), target) : from;
      const there = pages.find((one) => (id ? idsOf(one, path).includes(id) : one.file === path));
      const anchor = id && `#${id}`;
      if (there === on && anchor) return anchor;
      return `${there ? ways.page(there.kind) : ways.file(path)}${anchor}`;
    }
    const led = (html: string, from: string, on: Gathered) =>
      new HTMLRewriter()
        .on("a[href]", {
          element(a) {
            const href = wayTo(a.getAttribute("href") ?? "", from, on);
            if (!WHOLE.test(href) || href.startsWith(ways.site))
              return void a.setAttribute("href", href);
            const setAttribute = (name: string, value: string) => void a.setAttribute(name, value);
            leaving(
              { setAttribute, classList: { add: (name) => setAttribute("class", name) } },
              href,
            );
          },
        })
        .transform(html);

    return new Map(
      pages.map((page) => [
        page.kind,
        {
          title: page.title,
          description: page.description,
          opening: led(page.opening, page.file, page),
          parts: page.parts.map(({ id, title, html, from }) => ({
            id,
            title,
            html: led(html, from, page),
          })),
        },
      ]),
    );
  };
}
