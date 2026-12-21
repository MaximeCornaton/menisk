import { make, outside, terminal } from "../dom.ts";
import type { Block, Hue, Section } from "../text/docs/types.ts";
import type { Words } from "../text/words.ts";

/** Hues for things that follow one another: the cubes of the home page. */
const HUES: Hue[] = ["orange", "violet", "green", "yellow", "pink"];

/** A link that leaves the site is written `[its words](https://address)`. */
const LINK = /\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g;

/** A word between backticks is code, and `[words](https://address)` is a link to another site. */
export function inline(text: string): Node[] {
  return text.split("`").flatMap((part, index) => {
    if (index % 2) return [make("code", part)];
    const nodes: Node[] = [];
    let from = 0;
    for (const found of part.matchAll(LINK)) {
      nodes.push(document.createTextNode(part.slice(from, found.index)));
      nodes.push(outside(found[1] ?? "", found[2] ?? ""));
      from = found.index + found[0].length;
    }
    nodes.push(document.createTextNode(part.slice(from)));
    return nodes;
  });
}

const line = (name: string, text: string) => make(name, ...inline(text));

/** The badge of a card: the cube of the home page, flat, with its edge below. */
const badge = (hue: Hue, label = "") => make(`i.cube.${hue}`, label);

/** Each kind of block, by its kind. */
type ByKind = { [One in Block as One["kind"]]: One };
type Kind = keyof ByKind;

/** How each kind of block is drawn. */
const DRAW: { [K in Kind]: (block: ByKind[K], words: Words) => HTMLElement } = {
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

export function draw(block: Block, words: Words): HTMLElement {
  return drawAs(block.kind, block, words);
}

/** Draws a block with the drawing of its kind: the kind ties the two, so the checker needs no word from us. */
function drawAs<K extends Kind>(kind: K, block: ByKind[K], words: Words): HTMLElement {
  return DRAW[kind](block, words);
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
