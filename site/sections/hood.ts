import { capacityOf } from "../../src/domain/machine.ts";
import { drawCube, hueOf, MEMORY } from "../draw/cube.ts";
import { drawLabel, LABELS, type Label } from "../draw/label.ts";
import { type Point, pathOf, placeAlong } from "../draw/way.ts";
import { poseOf } from "../kit/block.ts";
import { comeIn } from "../kit/coming.ts";
import { find, heading, make, whileSeen, writeText } from "../kit/dom.ts";
import type { Rendering } from "../kit/lifetime.ts";
import { draw, ink, set } from "../kit/svg.ts";
import type { Words } from "../text/words.ts";
import { VISITOR } from "../visitor.ts";

const WIDTH = 1180;
const HEIGHT = 720;
/** A step's words stand this far at the right of its number. */
const LABEL_OFFSET = 23;
/** A card's edge shows this far at the right of the card and below it, a block's edge a little more. */
const CARD_EDGE = { x: 3, y: 7 };
const BLOCK_EDGE = { x: 4, y: 9 };
const CARD_ROUND = 20;
const BLOCK_ROUND = 28;
/** The reflection of a block: from its corner, the stroke goes up, bends and goes along. */
const SHINE = { start: 40, rise: 32, corner: 14, curve: 32, end: 46 };
/** A colour square in the queue window, its left and the part of its height above the baseline of its line. */
const SWATCH = { x: 556, size: 12, above: 11, round: 3 };
/** The size of a text of the drawing is its class in page.css. */
type Voice =
  | "zone-name"
  | "zone-more"
  | "system-name"
  | "system-used"
  | "code-title"
  | "code-typed"
  | "code-row";
/** Milliseconds on each step, and the part of them in which something moves. */
const STAYS = 3200;
const MOVES = 0.5;

export interface Step {
  /** From where to where. */
  way: readonly Point[];
  /** It goes there and comes back: a question and its answer. */
  back?: true;
  /** Where its number is, its words at the right. */
  at: [x: number, y: number];
  /** The command itself moves, or only a fact about it. */
  carries: "command" | "fact";
}

/** In the order of `words.hood.steps`. */
const STEPS: Step[] = [
  {
    way: [
      [246, 148],
      [476, 148],
    ],
    at: [288, 118],
    carries: "command",
  },
  {
    way: [
      [476, 196],
      [246, 196],
    ],
    at: [288, 226],
    carries: "command",
  },
  {
    way: [
      [246, 360],
      [476, 360],
    ],
    at: [288, 326],
    carries: "command",
  },
  {
    way: [
      [562, 520],
      [562, 600],
    ],
    back: true,
    at: [346, 560],
    carries: "fact",
  },
  {
    way: [
      [1040, 218],
      [1040, 266],
      [650, 266],
      [650, 302],
    ],
    at: [780, 242],
    carries: "fact",
  },
  {
    way: [
      [748, 372],
      [938, 372],
    ],
    at: [780, 342],
    carries: "command",
  },
  {
    way: [
      [938, 468],
      [748, 468],
    ],
    at: [780, 498],
    carries: "fact",
  },
  {
    way: [
      [476, 468],
      [246, 468],
    ],
    at: [288, 434],
    carries: "fact",
  },
  {
    way: [
      [666, 520],
      [666, 600],
    ],
    at: [692, 566],
    carries: "fact",
  },
];

/** A step of the drawing: its way, its number, and its words at the right of the number, on the line of its middle. */
export function drawStep(
  svg: Element,
  { way, back, at: [x, y] }: Step,
  index: number,
  words: string,
) {
  const group = draw("g", { class: "step" }, svg);
  const line = draw("path", { d: pathOf(way), class: "arrow", "marker-end": "url(#head)" }, group);
  // One line for the two, a head at each end.
  if (back) set(line, { "marker-start": "url(#head)" });
  const number = draw("g", { class: "number", transform: `translate(${x} ${y})` }, group);
  draw("circle", { r: 14 }, number);
  drawLabel(number, LABELS.stepNumber, { "text-anchor": "middle" }, String(index + 1));
  drawLabel(group, LABELS.step, { x: x + LABEL_OFFSET, y, fill: ink("ink") }, words);
  return group;
}

export function showHood(words: Words, rendering: Rendering): void {
  const { title, lead, steps } = words.hood;
  const svg = draw("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, "aria-hidden": "true" });
  drawPlaces(svg, words);
  const caption = make("p");
  let current = 0;
  let spent = 0;

  const marks = STEPS.map((step, index) => {
    const group = drawStep(svg, step, index, steps[index]?.[0] ?? "");
    group.addEventListener("click", () => go(index));
    return group;
  });

  const cube = drawCube("build", { x: 0, y: 0, side: 40 }, svg, false);
  const fact = draw("circle", { r: 8, fill: ink("orange"), class: "fact" }, svg);

  const list = steps.map(([name = "", what = ""], index) => {
    const button = make("button", make("b", String(index + 1)), make("span", name));
    button.setAttribute("type", "button");
    button.addEventListener("click", () => go(index));
    return make("li", button, make("p", what));
  });

  function go(index: number): void {
    current = index;
    spent = 0;
    marks.forEach((mark, each) => {
      mark.classList.toggle("now", each === index);
    });
    list.forEach((item, each) => {
      item.classList.toggle("now", each === index);
    });
    const [name = "", what = ""] = steps[index] ?? [];
    caption.replaceChildren(make("b", `${index + 1}. ${name}`), ` ${what}`);
    paint();
  }

  function paint(): void {
    const step = STEPS[current];
    if (!step) return;
    const part = Math.min(1, spent / (STAYS * MOVES));
    const eased = part < 0.5 ? 2 * part * part : 1 - 2 * (1 - part) ** 2;
    const there = step.back ? [...step.way, ...step.way.toReversed().slice(1)] : step.way;
    const { x, y } = placeAlong(there, eased);
    const command = step.carries === "command";
    set(cube, { transform: poseOf({ x, y, side: 40 }), opacity: command ? 1 : 0 });
    set(fact, { cx: x, cy: y, opacity: command ? 0 : 1 });
  }

  const opening = heading(title, lead);
  const drawing = make("figure", svg, make("figcaption", caption));
  const told = make("ol", ...list);
  find("hood").replaceChildren(make("div.page", opening, drawing, told));
  comeIn(rendering, opening);
  // The places first, then the steps between them, in their order.
  comeIn(rendering, drawing, [[drawing, "below"], ...marks.map((mark) => [mark, "left"] as const)]);
  comeIn(
    rendering,
    told,
    list.map((step) => [step, "right"]),
  );
  go(0);
  whileSeen(
    svg,
    (elapsed) => {
      spent += elapsed;
      if (spent > STAYS) go((current + 1) % STEPS.length);
      else paint();
    },
    rendering.life,
  );
}

/** Who is there, each drawn as the thing it is on the rest of the page. */
function drawPlaces(svg: Element, { hood, gigabytes }: Words): void {
  const head = { id: "head", viewBox: "0 0 10 10", refX: 8, refY: 5, orient: "auto-start-reverse" };
  const marker = draw(
    "marker",
    { ...head, markerWidth: 5, markerHeight: 5 },
    draw("defs", {}, svg),
  );
  draw("path", { d: "M0 0L10 5L0 10Z", fill: "context-stroke" }, marker);

  const zone = (x: number, width: number, name: string, more: string, fill: string) => {
    draw("rect", { x, y: 0, width, height: 536, rx: 32, fill: ink(fill) }, svg);
    write(svg, x + width / 2, 40, name, "zone-name", "ink");
    write(svg, x + width / 2, 64, more, "zone-more", "soft");
  };
  zone(0, 262, hood.agentTool, hood.claude, "mist");
  zone(456, 312, "Menisk", hood.menisk, "glass");
  zone(920, 260, hood.machine, hood.systems, "mist");
  draw("rect", { x: 330, y: 588, width: 850, height: 122, rx: 32, fill: ink("mist") }, svg);

  // The agent: a window like those of the agents at work, the command typed in it.
  card(svg, 24, 92, 214, 410);
  code(svg, 44, 124, "claude", "code-title", "ink");
  draw("path", { d: "M24 140H238", stroke: ink("line"), "stroke-width": 1.5 }, svg);
  code(svg, 44, 176, "$ npm run build", "code-typed", "ink");
  draw("rect", { x: 44, y: 184, width: 9, height: 17, rx: 2, fill: ink("orange") }, svg);

  // Menisk: two blocks of its own colour, shining like the cubes.
  drawBlock(svg, 480, 96, 264, 116, "hook", LABELS.hook);
  drawBlock(svg, 480, 310, 264, 198, "run", LABELS.run);

  // The system: the bar of the memory section, the command and another one in the share of the large.
  card(svg, 942, 92, 216, 120);
  write(svg, 1050, 128, hood.system, "system-name", "ink");
  const share = capacityOf(VISITOR).large.memory;
  const bar = { x: 966, y: 150, width: 168, height: 22 };
  draw("rect", { ...bar, rx: 6, fill: ink("glass") }, svg);
  let x = bar.x;
  for (const command of ["build", "tsc"] as const) {
    const width = (bar.width * MEMORY[command]) / share;
    draw("rect", { ...bar, x, width, fill: hueOf(command) }, svg);
    x += width;
  }
  draw("rect", { ...bar, rx: 6, fill: "none", stroke: ink("card"), "stroke-width": 3 }, svg);
  const used = `${gigabytes(MEMORY.build + MEMORY.tsc)} / ${gigabytes(share)}`;
  write(svg, 1050, 196, used, "system-used", "soft");

  // The command: the cube that falls everywhere else on the page.
  drawCube("build", { x: 1046, y: 412, side: 150, turn: -4 }, svg);

  // On the disk: the queue window, small, and a file of rules.
  card(svg, 480, 606, 264, 88);
  code(svg, 500, 630, "queue.db", "code-title", "ink");
  const rows = [
    ["RUN", "runs", "build"],
    ["WAIT", "waits", "tsc"],
  ] as const;
  rows.forEach(([state, hue, command], index) => {
    const y = 656 + index * 24;
    code(svg, 500, y, state, "code-row", hue);
    const swatch = { x: SWATCH.x, y: y - SWATCH.above, width: SWATCH.size, height: SWATCH.size };
    draw("rect", { ...swatch, rx: SWATCH.round, fill: hueOf(command) }, svg);
    code(svg, 576, y, command, "code-row", "ink");
  });
  card(svg, 942, 606, 216, 88);
  const page = { d: "M966 624h26l10 10v40h-36z", fill: ink("glass"), stroke: ink("soft") };
  draw("path", { ...page, "stroke-width": 1.5 }, svg);
  code(svg, 1016, 640, "rules.json", "code-title", "ink");
  code(svg, 1016, 662, '"cost": 6,', "code-row", "soft");
  code(svg, 1016, 682, '"timeout": 45', "code-row", "soft");
}

/** A window of the page: a card on its edge. */
function card(svg: Element, x: number, y: number, width: number, height: number): void {
  const shape = { width, height, rx: CARD_ROUND };
  draw("rect", { x: x + CARD_EDGE.x, y: y + CARD_EDGE.y, ...shape, fill: ink("card-edge") }, svg);
  draw("rect", { x, y, ...shape, fill: ink("card") }, svg);
}

/** A block of Menisk's colour, its edge in the shade and its reflection, like the cubes. */
export function drawBlock(
  svg: Element,
  x: number,
  y: number,
  width: number,
  height: number,
  name: string,
  voice: Label,
): void {
  const shape = { width, height, rx: BLOCK_ROUND };
  draw("rect", { x: x + BLOCK_EDGE.x, y: y + BLOCK_EDGE.y, ...shape, fill: ink("night") }, svg);
  draw("rect", { x, y, ...shape, fill: ink("brand") }, svg);
  const shine = { fill: "none", stroke: ink("brand-shine"), "stroke-linecap": "round" };
  const [left, top] = [x + SHINE.corner, y + SHINE.corner];
  const d = `M${left} ${y + SHINE.start}V${y + SHINE.rise}Q${left} ${top} ${x + SHINE.curve} ${top}H${x + SHINE.end}`;
  draw("path", { d, "stroke-width": 6.5, ...shine }, svg);
  const middle = { x: x + width / 2, y: y + height / 2, "text-anchor": "middle" };
  drawLabel(svg, voice, { ...middle, fill: ink("on-cube") }, name);
}

function write(svg: Element, x: number, y: number, words: string, voice: Voice, hue: string): void {
  const text = { x, y, "text-anchor": "middle", fill: ink(hue), class: voice };
  writeText(draw("text", text, svg), words);
}

/** What a terminal or a file shows, from the left. */
function code(svg: Element, x: number, y: number, words: string, voice: Voice, hue: string): void {
  writeText(draw("text", { x, y, fill: ink(hue), class: voice }, svg), words);
}
