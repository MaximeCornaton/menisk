import type { Hue } from "../kit/block.ts";
import { make, outside, terminal } from "../kit/dom.ts";
import { SITE } from "../repository.ts";
import type { Block, Section } from "../text/docs/types.ts";
import type { Words } from "../text/words.ts";

/** Hues for things that follow one another: the cubes of the home page. */
const HUES: Hue[] = ["orange", "violet", "green", "yellow", "pink"];

/** A link in a text is written `[its words](https://address)`. */
const LINK = /\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g;

/** A link of a text: one to a file or a page of this very site stays in the tab, with no arrow. */
function linked(name: string, href: string): HTMLElement {
  if (!href.startsWith(SITE)) return outside(name, href);
  const link = make("a", name);
  link.setAttribute("href", href);
  return link;
}

/** A word between backticks is code, and `[words](https://address)` is a link. */
export function inline(text: string): Node[] {
  return text.split("`").flatMap((part, index) => {
    if (index % 2) return [make("code", part)];
    const nodes: Node[] = [];
    let from = 0;
    for (const found of part.matchAll(LINK)) {
      nodes.push(document.createTextNode(part.slice(from, found.index)));
      nodes.push(linked(found[1] ?? "", found[2] ?? ""));
      from = found.index + found[0].length;
    }
    nodes.push(document.createTextNode(part.slice(from)));
    return nodes;
  });
}

const line = (name: string, text: string) => make(name, ...inline(text));

/** The badge of a card: the cube of the home page, flat, with its edge below. */
const badge = (hue: Hue, label = "") => make(`i.cube.${hue}`, label);

/** Each kind of block by its name: what lets one function draw a block through the drawer of its kind. */
type BlockOf = { [B in Block as B["kind"]]: B };

const DRAW: { [K in keyof BlockOf]: (block: BlockOf[K], words: Words) => HTMLElement } = {
  text: ({ text }) => line("p.doc-text", text),

  callout: ({ tone, text }, words) =>
    make(`div.callout.${tone}`, make("p.callout-title", words.docs.tones[tone]), line("p", text)),

  steps: ({ items }) =>
    make(
      "ol.steps",
      ...items.map(({ title, text }, index) =>
        make(
          "li",
          badge(HUES[index % HUES.length] ?? "orange", String(index + 1)),
          line("h3", title),
          line("p", text),
        ),
      ),
    ),

  cards: ({ items }) =>
    make(
      "ul.cards",
      ...items.map(({ title, text, hue }) =>
        make("li", ...(hue ? [badge(hue)] : []), line("h3", title), line("p", text)),
      ),
    ),

  layers: ({ items }, words) =>
    make(
      "ol.layers",
      ...items.map(({ name, imports, text, hue }) =>
        make(
          `li.${hue}`,
          badge(hue),
          make("div", make("h3", make("code", name)), line("p", text)),
          make("span.imports", `${words.docs.imports}: ${imports}`),
        ),
      ),
    ),

  commands: ({ items }) =>
    make(
      "div.commands",
      ...items.map(({ command, text, lines }) =>
        make(
          "article.card",
          make("h3", make("code", command)),
          line("p", text),
          ...(lines
            ? [make("div.terminal.dark", make("div.lines", ...lines.map((one) => make("p", one))))]
            : []),
        ),
      ),
    ),

  terminal: ({ name, place, lines, title, text }) => {
    const window = terminal(name, place, ...lines.map((one) => make("p", one)));
    window.classList.add("dark");
    if (!title) return make("div.single", window);
    return make("div.split", make("div", line("h3", title), line("p.lead", text ?? "")), window);
  },

  facts: ({ title, text, items }) =>
    make(
      "div.facts",
      ...(title ? [line("h3", title)] : []),
      ...(text ? [line("p.lead", text)] : []),
      make("dl", ...items.map(({ term, text }) => make("div", line("dt", term), line("dd", text)))),
    ),

  chips: ({ items, quiet = [] }) =>
    make(
      "p.chips",
      ...items.map((one) => line("span", one)),
      ...quiet.map((one) => line("span.quiet", one)),
    ),

  details: ({ title, blocks }, words) =>
    make(
      "details.more",
      make("summary", ...inline(title)),
      ...blocks.map((one) => draw(one, words)),
    ),
};

const drawAs = <K extends keyof BlockOf>(kind: K, block: BlockOf[K], words: Words) =>
  DRAW[kind](block, words);

export function draw(block: Block, words: Words): HTMLElement {
  return drawAs(block.kind, block, words);
}

/** A section: what it is called, one line, then its blocks. */
export function drawSection({ id, title, lead, blocks }: Section, words: Words): HTMLElement {
  const part = make(
    "section.part",
    make("div.heading", make("h2", ...inline(title)), line("p.lead", lead)),
  );
  part.id = id;
  part.append(...blocks.map((block) => draw(block, words)));
  return part;
}
