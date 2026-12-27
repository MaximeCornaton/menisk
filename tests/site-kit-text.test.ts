import { describe, expect, test } from "bun:test";
import { blocks, opened } from "../site/kit/build/blocks.ts";
import { ledBy } from "../site/kit/build/links.ts";
import {
  headingsOf,
  htmlOf,
  picturesIn,
  plain,
  renamed,
  sectionsOf,
  shownOnGitHub,
} from "../site/kit/build/markdown.ts";
import { callout } from "../site/kit/build/passes/callout.ts";
import { facts } from "../site/kit/build/passes/facts.ts";
import { type PassWords, passed } from "../site/kit/build/passes/run.ts";
import { steps } from "../site/kit/build/passes/steps.ts";
import { readingPage } from "../site/kit/build/reading-page.ts";
import { NUMBERS, TONE_NAMES } from "../site/kit/build/spoken.ts";
import { type Source, textPages, type Ways } from "../site/kit/build/text-pages.ts";
import { translations } from "../site/kit/build/translation.ts";

// The text engine of a site (site/kit/build): pages made from the Markdown of its repository, and what it refuses.

const WORDS: PassWords = { tones: TONE_NAMES.en };
const SITE = "https://example.org/thing/";

const { textsIn, stampOf } = translations<"en" | "fr">({
  first: "en",
  codes: ["en", "fr"],
  numbers: NUMBERS,
});
/** A repository in memory. */
const reading = (files: Record<string, string>) => async (path: string) => {
  const file = files[path];
  if (file === undefined) throw new Error(`no ${path}`);
  return file;
};

describe("Markdown", () => {
  test("names its headings as GitHub does, accents kept, those named alike numbered", () => {
    const html = htmlOf("## Été & co `a`\n\n## Same\n\n## Same\n\n```\n## not one\n```\n");
    expect(headingsOf(html)).toEqual(["été--co-a", "same", "same-1"]);
    expect(plain("A **word** of `code`,\non two lines.")).toBe("A word of code, on two lines.");
  });

  // What loads, what runs, what a browser ends another way than it is written, and what closes a box around the page.
  test.each([
    '<script src="https://example.net/a.js"></script>',
    '<IFRAME src="https://example.net/"></IFRAME>',
    "<p onclick=run() ",
    "<!-- no end",
    "<![CDATA[ no end",
    "</section>",
    "<blockquote><p>a</blockquote>\n</div>",
    "<details open>\n<summary>a</summary>\n\n</details>",
    '<details ontoggle="run()">\n<summary>a</summary>\n\n</details>',
    "<details>\n<summary><svg onload=run()></summary>\n\n</details>",
    "</details>",
    "> <style\n",
  ])("is refused with a block of HTML that is no part that folds: %j", (written) => {
    expect(() => htmlOf(`Text.\n\n${written}\n`)).toThrow("no part that folds");
  });

  test.each([
    "A <b>word</b>.",
    "A <img src=a onerror=run()>.",
    "A </section>.",
    "A <!-- note -->.",
    "| a |\n| - |\n| <i> |",
    "## A <a href=' javascript:run()'>title</a>",
    "<https://example.net/>",
  ])("is refused with HTML in a line: %j", (written) => {
    expect(() => htmlOf(`Text.\n\n${written}\n`)).toThrow("in a line of its text");
  });

  test("is refused with a part that folds and has no end", () => {
    expect(() => htmlOf("<details>\n<summary>a</summary>\n\nText.\n")).toThrow("has no end");
  });

  test.each([
    "> <details>\n> <summary>a</summary>\n\nText.\n\n</details>\n",
    "- <details>\n  <summary>a</summary>\n\nText.\n\n</details>\n",
    "> ## Part\n>\n> in\n\nText.\n",
    "1. ## Part\n\nText.\n",
  ])("is refused with a part, or one that folds, in a quote or a list: %j", (written) => {
    expect(() => htmlOf(written)).toThrow("in a quote or a list");
  });

  test("is refused with a part in one that folds", () => {
    const folded = "<details>\n<summary>a</summary>\n\n## Part\n\n</details>\n";
    expect(() => htmlOf(folded)).toThrow("holds the part Part in one that folds");
  });

  test("is cut at its parts, with nothing before the first when it begins with it", () => {
    const cut = sectionsOf(htmlOf("## A\n\na\n\n## B\n"));
    expect([cut.opening, cut.sections.map(({ id }) => id)]).toEqual(["", ["a", "b"]]);
  });

  test("names a heading written on two lines", () => {
    const html = htmlOf("Text.\n\na\nb\n---\n\n## C\n");
    expect(headingsOf(html)).toEqual(["ab", "c"]);
    expect(headingsOf(renamed(html, ["x", "y"]))).toEqual(["x", "y"]);
    expect(sectionsOf(html).sections.map(({ title }) => title)).toEqual(["a\nb", "C"]);
  });

  test("shows a tag in code, or escaped, as words", () => {
    expect(htmlOf("`<b>` \\<b> &lt;b>\n")).toBe(
      "<p><code>&lt;b&gt;</code> &lt;b&gt; &lt;b&gt;</p>\n",
    );
  });

  test("is cut into the elements of its top level, joined as they were", () => {
    const html = "<p>a<br />b</p>\n<!-- c -->\n<ul>\n<li>d</li>\n</ul>\n";
    expect(blocks(html)).toEqual(["<p>a<br />b</p>\n<!-- c -->\n", "<ul>\n<li>d</li>\n</ul>\n"]);
    expect(opened("<ul>\n<li>d</li>\n</ul>\n")).toEqual(["<ul>", "\n<li>d</li>\n", "</ul>\n"]);
    expect(() => blocks("<div>\n<p>a</p>\n")).toThrow("left open");
    expect(() => opened("<hr />")).toThrow("no element whole");
  });

  test("its pictures are read in every form that GitHub draws, and none in its code", () => {
    const text = [
      "![a](a.png) ![b][b] `![no](no.png)`",
      "",
      "<picture><source srcset='c.png 1x, //x.example/d.png 2x'><img",
      '  src="e.png"></picture>',
      "",
      "[b]: https://x.example/b.png",
    ].join("\n");
    expect(picturesIn(shownOnGitHub(text)).sort()).toEqual([
      "//x.example/d.png",
      "a.png",
      "c.png",
      "e.png",
      "https://x.example/b.png",
    ]);
  });
});

describe("a pass", () => {
  const drawn = (markdown: string) => passed(htmlOf(markdown), [callout, facts, steps], WORDS);

  test("draws an alert as a remark of its tone", () => {
    expect(drawn("> [!TIP]\n> Said.\n")).toBe(
      '<div class="callout tip">\n<p class="callout-title">Tip</p>\n<p>Said.</p>\n</div>\n',
    );
    expect(drawn("> [!TIP]\n>\n> - Said.\n")).toBe(
      '<div class="callout tip">\n<p class="callout-title">Tip</p>\n<ul>\n<li>Said.</li>\n</ul>\n</div>\n',
    );
    expect(drawn("> A quote.\n")).toStartWith("<blockquote>");
    expect(drawn("`[!TIP]`\n")).toContain("<code>[!TIP]</code>");
  });

  test.each([
    "> [!NOTE] on its line\n",
    "> [!ELSE]\n> Said.\n",
    "<details>\n<summary>a</summary>\n\n> [!NOTE]\n> Said.\n\n</details>\n",
  ])("refuses an alert it has not drawn: %j", (markdown) => {
    expect(() => drawn(markdown)).toThrow("no alert there");
  });

  test("draws a tight list whose every item begins with its name as short facts", () => {
    const list = "- **Name.** Said.\n- **Why?** Because.\n";
    const short =
      '<dl class="facts">\n<div><dt>Name</dt><dd>Said.</dd></div>\n<div><dt>Why?</dt><dd>Because.</dd></div>\n</dl>\n';
    expect(drawn(list)).toBe(short);
    expect(drawn(`<details>\n<summary>a</summary>\n\n${list}\n</details>\n`)).toContain(short);
    expect(drawn("- plain\n")).toStartWith("<ul>");
  });

  test("draws a numbered list of named items as steps, each under the block of its number", () => {
    const box = (hue: string, number: number, name: string) =>
      `<li><i class="cube ${hue}">${number}</i><h3>${name}</h3><div>Said.</div></li>\n`;
    expect(drawn("1. **One.** Said.\n2. **Two?** Said.\n")).toBe(
      `<ol class="steps">\n${box("violet", 1, "One")}${box("orange", 2, "Two?")}</ol>\n`,
    );
    const six = [1, 2, 3, 4, 5, 6].map((number) => `${number}. **N.** Said.\n`).join("");
    expect(drawn(six)).toContain('<i class="cube violet">6</i>');
    expect(drawn("1. plain\n")).toStartWith("<ol>");
  });

  test.each([
    "- **Name** said.\n",
    "- **Name.** Said.\n\n- **Other.** Said.\n",
    "- **Name.** Said.\n- other\n",
    "1. **Name** said.\n",
    "3. **Name.** Said.\n",
  ])("refuses a list left with a name in bold: %j", (markdown) => {
    expect(() => drawn(markdown)).toThrow("starts in bold");
  });
});

describe("a translation", () => {
  const FIRST = "# Title\n\nOf 1,300 runs, 1.5 each, the 1st.\n\n## A part\n\n[there](#a-part)\n";
  const FRENCH =
    "# Titre\n\nSur 1 300 essais, 1,5 chacun, le 1er.\n\n## Une partie\n\n[là](#une-partie)\n";
  const read = (french: string, first = FIRST) =>
    textsIn(
      "fr",
      ["a.md"],
      reading({ "a.md": first, "a.fr.md": `${french}\n${stampOf("a.md", first)}\n` }),
    );

  test("takes the names of the first, numbers written as its language writes them", async () => {
    const html = (await read(FRENCH)).get("a.md")?.html;
    expect(headingsOf(html ?? "")).toEqual(["title", "a-part"]);
    expect(html).toContain('href="#a-part"');
  });

  test("is refused once the first file has changed", async () => {
    const behind = reading({
      "a.md": `${FIRST}\nMore.\n`,
      "a.fr.md": `${FRENCH}\n${stampOf("a.md", FIRST)}\n`,
    });
    await expect(textsIn("fr", ["a.md"], behind)).rejects.toThrow("a.fr.md is behind a.md");
  });

  test("is refused with an anchor that holds on the site alone", async () => {
    const french = FRENCH.replace("#une-partie", "#a-part");
    await expect(read(french)).rejects.toThrow("a.fr.md leads to #a-part, which a.fr.md has not");
  });

  test.each([
    ["another number", FRENCH.replace("1 300", "1,300")],
    ["a number written as a word", FRENCH.replace("1er", "premier")],
    ["a block missing", FRENCH.replace("\n\n[là](#une-partie)", "")],
    ["another link", FRENCH.replace("#une-partie", "other.md")],
    ["a word in bold that the first has not", FRENCH.replace("essais", "**essais**")],
    ["a rule that the first has not", FRENCH.replace("\n\n## ", "\n\n---\n\n## ")],
  ])("is refused with %s", async (_, french) => {
    await expect(read(french)).rejects.toThrow("is not made as a.md");
  });

  test("leads to no file of another language but its own first", async () => {
    const files = { "a.md": "# A\n\n[b](b.md)\n", "b.md": "# B\n" };
    const french = (path: "a.md" | "b.md", text: string) =>
      `${text}\n${stampOf(path, files[path])}\n`;
    const inRepository = reading({
      ...files,
      "a.fr.md": french("a.md", "# A\n\n[b](b.md)\n"),
      "b.fr.md": french("b.md", "# B\n"),
    });
    await expect(textsIn("fr", ["a.md", "b.md"], inRepository)).rejects.toThrow(
      "which is in another language",
    );
  });
});

describe("a link", () => {
  test.each([
    ["https://example.net/#a", { address: "https://example.net/#a" }],
    ["mailto:a@example.net", { address: "mailto:a@example.net" }],
    ["#%C3%A9t%C3%A9", { path: "docs/a.md", id: "été" }],
    ["../b.md#c", { path: "b.md", id: "c" }],
    ["b.md", { path: "docs/b.md", id: "" }],
  ])("%s leads where it says", (link, led) => {
    expect(ledBy(link, "docs/a.md")).toEqual(led);
  });

  test.each([
    ["javascript:run()", "javascript is not led to"],
    ["JavaScript:run()", "JavaScript is not led to"],
    ["data:text/html,a", "data is not led to"],
    ["http://example.net/", "http is not led to"],
    ["#100%", "whose anchor cannot be read"],
  ])("%s is refused, with the file that holds it", (link, said) => {
    expect(() => ledBy(link, "docs/a.md")).toThrow(`docs/a.md leads to ${link}`);
    expect(() => ledBy(link, "docs/a.md")).toThrow(said);
  });
});

type Kind = "guide" | "news";
const PASSES = [callout, facts];
const MANIFEST: Record<Kind, Source> = {
  guide: { file: "docs/guide.md", passes: PASSES },
  news: { file: "docs/news.md", parts: [["docs/guide.md", "end"]], passes: PASSES },
};
const GUIDE = [
  "# The guide",
  "What it is. And more.",
  "## Start",
  `[down](#end) [file](../LICENSE) [news](news.md) [own](${SITE}a.txt) [away](https://example.net/)`,
  "## End",
  "Done.",
  "",
].join("\n\n");
const FILES = { "docs/guide.md": GUIDE, "docs/news.md": "# News\n\nWhat is new.\n" };

const pagesOf = (
  files: Record<string, string> = FILES,
  language: "en" | "fr" = "en",
  manifest: Record<Kind, Source> = MANIFEST,
) => {
  const ways: Ways<Kind> = {
    read: reading(files),
    page: (kind) => `./${kind}/`,
    file: (path) => `https://forge.example/${path}`,
    site: SITE,
  };
  return textPages<Kind, "en" | "fr">({ manifest, textsIn })(language, ways, WORDS);
};

describe("the pages of text", () => {
  test("are cut at their headings, each part taking the name of its own", async () => {
    const guide = (await pagesOf()).get("guide");
    expect(guide?.opening).toContain('id="the-guide"');
    expect([guide?.title, guide?.description]).toEqual(["The guide", "What it is."]);
    expect(guide?.parts.map(({ id, title }) => [id, title])).toEqual([
      ["start", "Start"],
      ["end", "End"],
    ]);
    expect(guide?.parts[1]?.html).toBe("<h2>End</h2>\n<p>Done.</p>\n");
  });

  test("lead to a page what a page holds, to its file the rest, and mark what leaves the site", async () => {
    const [start] = (await pagesOf()).get("guide")?.parts ?? [];
    const links = [...(start?.html.matchAll(/<a ([^>]*)>/g) ?? [])].map(([, said]) => said);
    const away = 'class="external" target="_blank" rel="noopener noreferrer"';
    expect(links).toEqual([
      'href="#end"',
      `href="https://forge.example/LICENSE" ${away}`,
      'href="./news/"',
      `href="${SITE}a.txt"`,
      `href="https://example.net/" ${away}`,
    ]);
  });

  test("lead to a heading by its accents, and to the title of a page", async () => {
    const news = "# Été\n\nWhat is new. [up](#été) [guide](guide.md#the-guide) [file](../a.md#b)\n";
    const page = (await pagesOf({ ...FILES, "docs/news.md": news })).get("news");
    const ways = [...(page?.opening.matchAll(/href="([^"]*)"/g) ?? [])].map(([, way]) => way);
    expect(ways).toEqual(["#été", "./guide/#the-guide", "https://forge.example/a.md#b"]);
  });

  test("write a link as an address and nothing more, in every language", async () => {
    const news =
      "# News\n\nWhat is new, [there](a.md#%22%20onmouseover=%22run%28%29%22%3E%3Ci%3E).\n";
    const guide = "# The guide\n\nWhat.\n\n## End\n\nDone.\n";
    const translated = (path: string, text: string) => `${text}\n${stampOf(path, text)}\n`;
    const files = {
      "docs/guide.md": guide,
      "docs/guide.fr.md": translated("docs/guide.md", guide),
      "docs/news.md": news,
      "docs/news.fr.md": translated("docs/news.md", news),
    };
    for (const language of ["en", "fr"] as const) {
      const attributes: string[] = [];
      new HTMLRewriter()
        .on("a, i", {
          element: (a) => void attributes.push(...[...a.attributes].map(([one = ""]) => one)),
        })
        .on("i", { element: () => void attributes.push("<i>") })
        .transform((await pagesOf(files, language)).get("news")?.opening ?? "");
      expect(attributes.toSorted()).toEqual(["class", "href", "rel", "target"]);
    }
  });

  test("take a part of another file when the manifest says so", async () => {
    const news = (await pagesOf()).get("news");
    expect(news?.parts.map(({ id }) => id)).toEqual(["end"]);
  });

  test.each<[string, Record<string, string>, string]>([
    [
      "a dead anchor",
      { "docs/news.md": "# News\n\nWhat is new, [lost](guide.md#gone).\n" },
      "leads to #gone",
    ],
    ["a picture", { "docs/news.md": "# News\n\nWhat is new. ![a](a.png)\n" }, "holds a picture"],
    ["HTML", { "docs/news.md": "# News\n\nWhat is <b>new</b>.\n" }, "docs/news.md: holds HTML"],
    ["a link in a heading", { "docs/news.md": "# News\n\nNew.\n\n## [a](b.md)\n" }, "holds a link"],
    ["no text", { "docs/news.md": "# News\n" }, "does not begin with a title and a text"],
    ["a part not there", { "docs/guide.md": "# The guide\n\nWhat.\n" }, "has no part end"],
    ["a shape left", { "docs/news.md": "# News\n\nNew. [!ELSE]\n" }, "docs/news.md, opening: "],
  ])("are refused with %s", async (_, changed, said) => {
    await expect(pagesOf({ ...FILES, ...changed })).rejects.toThrow(said);
  });

  test("hold all that Markdown writes, and `details`", async () => {
    const all = [
      "# News",
      "What *is* **new**, ~~old~~ `code`,  \nand [more](guide.md 'The guide').",
      "> Said.",
      "3. three",
      "- one",
      "| a | b |\n| :- | -: |\n| 1 | 2 |",
      "```ts\nx\n```",
      "---",
      "<details>\n<summary>More</summary>\n\n### Below\n\n</details>",
      "",
    ].join("\n\n");
    expect((await pagesOf({ ...FILES, "docs/news.md": all })).get("news")?.title).toBe("News");
  });

  test("are each drawn by the passes its own page names, a part taken from another file too", async () => {
    const list = "- **Name**, said.\n";
    const files = {
      "docs/guide.md": `# The guide\n\nWhat.\n\n## End\n\n${list}`,
      "docs/news.md": "# News\n\nNew.\n\n## Own\n\n- **Name.** Said.\n",
    };
    const manifest: Record<Kind, Source> = {
      guide: { file: "docs/guide.md", passes: [] },
      news: { file: "docs/news.md", passes: PASSES },
    };
    const pages = await pagesOf(files, "en", manifest);
    expect(pages.get("guide")?.parts[0]?.html).toContain("<ul>");
    expect(pages.get("news")?.parts[0]?.html).toContain('<dl class="facts">');
    const taking: Record<Kind, Source> = {
      ...manifest,
      news: { file: "docs/news.md", parts: [["docs/guide.md", "end"]], passes: PASSES },
    };
    await expect(pagesOf(files, "en", taking)).rejects.toThrow(
      "docs/guide.md, part end: a list left",
    );
  });

  test("say which file is refused, the translation when it is there", async () => {
    const guide = "# The guide\n\nWhat.\n\n## End\n\n- **Name.** Said.\n";
    const files = {
      "docs/guide.md": guide,
      "docs/guide.fr.md": `${guide.replace("Name.", "Name")}\n${stampOf("docs/guide.md", guide)}\n`,
      "docs/news.md": "# News\n\nNew.\n",
      "docs/news.fr.md": `# News\n\nNew.\n\n${stampOf("docs/news.md", "# News\n\nNew.\n")}\n`,
    };
    await expect(pagesOf(files, "fr")).rejects.toThrow("docs/guide.fr.md, part end: a list left");
    const unended = {
      ...files,
      "docs/guide.fr.md": files["docs/guide.fr.md"].replace("What.", "Quoi"),
    };
    await expect(pagesOf(unended, "fr")).rejects.toThrow("docs/guide.fr.md does not begin with");
  });

  describe("of a file that gives its parts alone", () => {
    const head = '<p align="center"><img src="logo.svg"></p>\n\nA <b>word</b>.\n';
    const DIFFERS = "is not the same from its first";
    const readme = (opening: string, part = "Said.") => `${opening}\n## Use\n\n${part}\n`;
    const manifest: Record<Kind, Source> = {
      ...MANIFEST,
      news: { file: "docs/news.md", parts: [["README.md", "use"]], passes: PASSES },
    };
    const built = (text: string) => pagesOf({ ...FILES, "README.md": text }, "en", manifest);

    test("does not read what stands before its first part: no page shows it", async () => {
      const page = (await built(readme(head))).get("news");
      expect(page?.parts.map(({ html }) => html)).toEqual(["<h2>Use</h2>\n<p>Said.</p>\n"]);
    });

    test.each([
      ["HTML in a part", readme(head, "<p>a</p>"), "no part that folds"],
      ["HTML in a line of a part", readme(head, "A <b>word</b>."), "in a line of its text"],
      ["a picture in a part", readme(head, "![a](a.png)"), "holds a picture"],
      ["no part", "# Use\n\nSaid.\n", "has no part use"],
      ["a `## ` in the code of its head", readme("```\n## Not one\n```\n"), DIFFERS],
      ["a `## ` in a comment of its head", readme("<!--\n## Not one\n-->\n"), DIFFERS],
      ["a part before it, underlined", readme("Other\n---\n"), DIFFERS],
      ["a part before it, in a quote", readme("> ## Other\n"), DIFFERS],
      ["the title of its part in the code of its head", readme("```\n## Use\n```\n"), DIFFERS],
      [
        "a link whose address is in its head",
        readme("[a]: https://x.example/\n", "See [a]."),
        DIFFERS,
      ],
      [
        "a link to its head",
        readme("# Top\n", "[up](#top)"),
        "no heading that is read in README.md",
      ],
    ])("is refused with %s", async (_, text, said) => {
      await expect(built(text)).rejects.toThrow(said);
    });

    test("is translated as any file, what stands before its first part left to whoever writes it", async () => {
      const first = readme(head);
      const french = `<p><img src="logo.svg"></p>\n\n## Usage\n\nDit.\n\n${stampOf("README.md", first)}\n`;
      const read = reading({ "README.md": first, "README.fr.md": french });
      const texts = await textsIn("fr", ["README.md"], read, new Set(["README.md"]));
      expect(headingsOf(texts.get("README.md")?.html ?? "")).toEqual(["use"]);
      await expect(textsIn("fr", ["README.md"], read)).rejects.toThrow("no part that folds");
    });
  });

  const SHELL = ["docs-switch", "docs-opening", "docs-rail", "docs-text"]
    .map((id) => `<div id="${id}"></div>`)
    .join("");
  const AROUND = {
    links: [{ name: "A & B", href: "./a/", current: true }],
    switchName: "Pages",
    railName: "Contents",
  };

  test("are written in the boxes of a shell, read with no script", async () => {
    const guide = (await pagesOf()).get("guide");
    if (!guide) throw new Error("no guide");
    const html = readingPage(SHELL, guide, AROUND);
    expect(html).toContain('<a href="./a/" aria-current="page">A &amp; B</a>');
    expect(html).toContain('<div id="docs-rail" aria-label="Contents"><a href="#start">Start</a>');
    expect(html).toContain('<section class="part prose" id="end"><h2>End</h2>');
    expect(() => readingPage("", guide, AROUND)).toThrow("the shell has no docs-switch");
    expect(() => readingPage(`${SHELL}<i id="start"></i>`, guide, AROUND)).toThrow(
      "two elements named start",
    );
  });
});
