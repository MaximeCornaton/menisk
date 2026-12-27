// The pages of text of a site, made from the Markdown of its repository: a text has one home, which GitHub and the site
// both show. A pipeline: the files are gathered in a language, each is cut at its `## ` headings, each part is drawn by
// the passes of its page, and the links are led. The manifest of the site says what each page is made of and drawn by.
import { leaving } from "../dom.ts";
import { isWhole, ledBy, linksLed } from "./links.ts";
import { idsIn, plain, sectionsOf } from "./markdown.ts";
import { type Pass, type PassWords, passed } from "./passes/run.ts";
import type { Read, Text, TextsIn } from "./translation.ts";
import { at } from "./where.ts";

/** One part of a page: a file, and the id of a `## ` heading in it. */
type Part = readonly [file: string, id: string];
export interface Source {
  /** Its title and its opening are those of the page. */
  file: string;
  /** In the order of the page; all those of the file when it says none. */
  parts?: readonly Part[];
  /** What draws the shapes of its opening and of its parts, in order. A pass refuses what it leaves: a page whose text
      is written otherwise than a pass reads it names no such pass. */
  passes: readonly Pass[];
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
}

/** What a page of results has the room to show. */
const FIRST_SENTENCE = /^.*?\.(?= |$)/;
const PICTURE = /<img /;

export function textPages<Kind extends string, Code extends string>({
  manifest,
  textsIn,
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

  /** The files that give no page its title and opening. */
  const partsOnly = new Set(
    files.filter((path) => kinds.every((kind) => manifest[kind].file !== path)),
  );

  /** A file, cut at its `## ` headings. */
  function cut({ file, markdown, html }: Text) {
    if (PICTURE.test(html)) throw new Error(`${file} holds a picture: a page of text has none`);
    const { opening, sections } = at(file, () => sectionsOf(html));
    const [title, description] = markdown.split("\n\n");
    return {
      written: file,
      title: plain(title?.replace(/^# /, "")),
      description: plain(description).match(FIRST_SENTENCE)?.[0] ?? "",
      opening,
      ids: idsIn(html),
      parts: sections.map(
        ({ id, title, html }): TextPart => ({
          id,
          title,
          // The part takes the name of its heading: it is what a link leads to and what the rail follows.
          html: `<h2>${title}</h2>\n${html}`,
        }),
      ),
    };
  }

  /** The pages of the manifest, with no link followed yet. */
  function gathered(texts: ReadonlyMap<string, Text>, words: PassWords) {
    const read = new Map([...texts].map(([path, text]) => [path, cut(text)]));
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
    const pages = kinds.map((kind) => {
      const { file, parts, passes } = manifest[kind];
      const { written, title, description, opening, parts: own } = fileOf(file);
      if (!title || !description)
        throw new Error(`${written} does not begin with a title and a text`);
      const drawn = (piece: string, from: string, where: string) =>
        at(`${fileOf(from).written}, ${where}`, () => passed(piece, passes, words));
      const taken = parts ?? own.map(({ id }): Part => [file, id]);
      return {
        title,
        description,
        kind,
        file,
        opening: drawn(opening, file, "opening"),
        parts: taken.map(partOf).map((part) => ({
          ...part,
          html: drawn(part.html, part.from, `part ${part.id}`),
        })),
      };
    });
    /** Whether a file that is read has this heading; one that is not read is for its own readers to follow. */
    const holds = (path: string, id: string) => read.get(path)?.ids.includes(id) ?? true;
    return { pages, holds };
  }

  /** Every page of text in a language. A link to what one of them holds goes there, any other to the file itself. */
  return async function pagesIn(
    language: Code,
    ways: Ways<Kind>,
    words: PassWords,
  ): Promise<ReadonlyMap<Kind, TextPage>> {
    const { pages, holds } = gathered(await textsIn(language, files, ways.read, partsOnly), words);
    type Gathered = (typeof pages)[number];

    const idsOf = ({ file, opening, parts }: Gathered, from: string) => [
      ...(file === from ? idsIn(opening) : []),
      ...parts.filter((part) => part.from === from).flatMap(({ id, html }) => [id, ...idsIn(html)]),
    ];

    function wayTo(link: string, from: string, on: Gathered): string {
      const led = ledBy(link, from);
      if ("address" in led) return led.address;
      const { path, id } = led;
      if (id && !holds(path, id))
        throw new Error(`${from} leads to #${id}, no heading that is read in ${path}`);
      const there = pages.find((one) => (id ? idsOf(one, path).includes(id) : one.file === path));
      const anchor = id && `#${id}`;
      if (there === on && anchor) return anchor;
      return `${there ? ways.page(there.kind) : ways.file(path)}${anchor}`;
    }
    const led = (html: string, from: string, on: Gathered) =>
      linksLed(html, (a, link) => {
        const href = wayTo(link, from, on);
        if (!isWhole(href) || href.startsWith(ways.site)) return void a.setAttribute("href", href);
        const setAttribute = (name: string, value: string) => void a.setAttribute(name, value);
        leaving({ setAttribute, classList: { add: (name) => setAttribute("class", name) } }, href);
      });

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
