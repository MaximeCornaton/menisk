// A text of the repository in another language: the same Markdown file beside the first (usage.fr.md), read on GitHub
// and on the site. The first one leads. Its translation says on its last line which state of the first it was made
// from, and has the same kinds of blocks in the same order, with the same code, links, numbers and count of bold words
// in each. What the words mean is for whoever writes it: no program checks that.
import { posix } from "node:path";
import { ledBy, linksLed } from "./links.ts";
import { fromFirstPart, headingsOf, htmlOf, renamed } from "./markdown.ts";
import { at } from "./where.ts";

export type Read = (path: string) => Promise<string>;
export interface Text {
  /** The file it is written in, for what is said of it. */
  file: string;
  markdown: string;
  html: string;
}

/** How a language writes a number: the characters that group its thousands, and those before its decimals. */
export interface Signs {
  group: string;
  decimal: string;
}

export interface Languages<Code extends string> {
  /** The language of the files the others translate. */
  first: Code;
  codes: readonly Code[];
  numbers: Record<Code, Signs>;
}

const BLOCK = /<(h\d|hr|p|ul|ol|li|table|tr|t[dh]|pre|blockquote|details|summary)\b[^>]*>/;
const inClass = (characters: string) => `[${characters.replace(/[\\\]^-]/g, "\\$&")}]`;

/** What reads the numbers of a text, each as one value however its language writes it. */
function numbersOf({ group, decimal }: Signs): (words: string) => string[] {
  const [apart, point] = [inClass(group), inClass(decimal)];
  const found = new RegExp(
    `(?:(?<!\\d)\\d{1,3}(?:${apart}\\d{3})+(?!\\d)|\\d+)(?:${point}\\d+)*`,
    "g",
  );
  const groups = new RegExp(apart, "g");
  const decimals = new RegExp(point, "g");
  return (words) =>
    Array.from(words.matchAll(found), ([number]) =>
      number.replace(groups, "").replace(decimals, "."),
    );
}

/** The blocks of a page in their order, each said by what does not change with the language: its kind, and the code,
    the links, the numbers and the bold words in it. */
function blocksOf(html: string, numbers: (words: string) => string[]): string[] {
  const [, ...cut] = html.split(BLOCK);
  return Array.from({ length: cut.length / 2 }, (_, at) => {
    const [kind = "", inside = ""] = cut.slice(2 * at);
    const all = (pattern: RegExp) => [...inside.matchAll(pattern)].map(([, one = ""]) => one);
    const words = inside.replace(/<code[^>]*>[^<]*|<[^>]*>|&#?\w+;/g, " ");
    const held = [
      ...all(/<code[^>]*>([^<]*)/g),
      ...all(/<a [^>]*href="([^"]*)"/g),
      ...all(/<(strong)>/g),
      ...numbers(words),
    ];
    return `${kind} [${held.toSorted().join(", ")}]`;
  });
}

/** The first block where a translation is not made as the first file; nothing when there is none. */
function apart(first: readonly string[], translated: readonly string[]): string {
  const longest = first.length > translated.length ? first : translated;
  const at = longest.findIndex((_, place) => first[place] !== translated[place]);
  if (at < 0) return "";
  const [there = "nothing", here = "nothing"] = [first[at], translated[at]];
  return `its block ${at + 1} is ${here}, that of the first is ${there}`;
}

/** The translations of a site: a factory of the one way to read its files in a language. */
export function translations<Code extends string>({ first, codes, numbers }: Languages<Code>) {
  const variant = new RegExp(`\\.(?:${codes.filter((code) => code !== first).join("|")})\\.md$`);
  /** The file of a text in a language, and the first file of any of them. */
  const fileIn = (path: string, language: Code) => path.replace(/\.md$/, `.${language}.md`);
  const firstOf = (path: string) => path.replace(variant, ".md");

  /** The last line of a translation. */
  const stampOf = (path: string, markdown: string) =>
    `<!-- From ${path}, ${new Bun.CryptoHasher("sha256").update(markdown).digest("hex").slice(0, 12)} -->`;

  /**
   * Every file of `paths` in a language, its headings and its links named as in the first: a link holds in all. Those of
   * `partsOnly` are read from their first part on (`fromFirstPart`).
   */
  async function textsIn(
    language: Code,
    paths: readonly string[],
    read: Read,
    partsOnly: ReadonlySet<string> = new Set(),
  ): Promise<ReadonlyMap<string, Text>> {
    const htmlFrom = (path: string, file: string, markdown: string) =>
      at(file, () => htmlOf(partsOnly.has(path) ? fromFirstPart(markdown) : markdown));
    const firsts = await Promise.all(
      paths.map(async (path) => {
        const markdown = await read(path);
        return { path, file: path, markdown, html: htmlFrom(path, path, markdown) };
      }),
    );
    if (language === first) return new Map(firsts.map((one) => [one.path, one]));

    const translated = await Promise.all(
      firsts.map(async (one) => {
        const file = fileIn(one.path, language);
        const markdown = await read(file);
        const stamp = stampOf(one.path, one.markdown);
        if (!markdown.endsWith(`\n${stamp}\n`))
          throw new Error(
            `${file} is behind ${one.path}: once it says the same, it ends with ${stamp}`,
          );
        const text = markdown.slice(0, -stamp.length - 1);
        return { one, file, markdown, html: htmlFrom(one.path, file, text) };
      }),
    );
    /** What each heading of a translation is named, and its name in the first file. */
    const names = new Map(
      translated.flatMap(({ one, file, html }) => {
        const these = headingsOf(html);
        return headingsOf(one.html).map((name, nth) => [`${file}#${these[nth]}`, name] as const);
      }),
    );
    const own = new Set(translated.map(({ file }) => file));
    function linkOf(link: string, file: string): string {
      const led = ledBy(link, file);
      if ("address" in led) return led.address;
      const { path } = led;
      // Its own first file is where its reader changes language; any other would leave them there with no notice.
      if (variant.test(file) && paths.includes(path) && path !== firstOf(file))
        throw new Error(`${file} leads to ${path}, which is in another language`);
      const named = names.get(`${path}#${led.id}`);
      // Its name in the first file would hold on the site and not on GitHub.
      if (led.id && named === undefined && own.has(path))
        throw new Error(`${file} leads to #${led.id}, which ${path} has not`);
      const id = named ?? led.id;
      const way = path === file ? "" : posix.relative(posix.dirname(file), firstOf(path));
      return id ? `${way}#${id}` : way;
    }
    const led = (html: string, file: string) =>
      linksLed(html, (a, link) => void a.setAttribute("href", linkOf(link, file)));
    const inFirst = numbersOf(numbers[first]);
    const inThis = numbersOf(numbers[language]);

    return new Map(
      translated.map(({ one, file, markdown, html }) => {
        const text = renamed(led(html, file), headingsOf(one.html));
        const differs = apart(blocksOf(led(one.html, one.path), inFirst), blocksOf(text, inThis));
        if (differs) throw new Error(`${file} is not made as ${one.path}: ${differs}`);
        return [one.path, { file, markdown, html: text }] as const;
      }),
    );
  }

  return { textsIn, stampOf };
}

export type TextsIn<Code extends string> = ReturnType<typeof translations<Code>>["textsIn"];
