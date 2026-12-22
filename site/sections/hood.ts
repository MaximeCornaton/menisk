import { capacityOf } from "../../src/domain/machine.ts";
import { find, heading, make, whileSeen, writeText } from "../dom.ts";
import { drawCube, hueOf, MEMORY, poseOf } from "../draw/cube.ts";
import { draw, ink, set } from "../draw/svg.ts";
import type { Rendering } from "../lifetime.ts";
import type { Words } from "../text/words.ts";
import { VISITOR } from "../visitor.ts";

const WIDTH = 1180;
const HEIGHT = 720;
/** A step's words stand this far at the right of its number, and their baseline this far below its middle. */
const LABEL_OFFSET = 23;
const LABEL_BASELINE = 5;
/** Milliseconds on each step, and the part of them in which something moves. */
const STAYS = 3200;
const MOVES = 0.5;

interface Step {
  /** From where to where. */
  path: string;
  /** Where its number is, its words at the right. */
  at: [x: number, y: number];
  /** The command itself moves, or only a fact about it. */
  carries: "command" | "fact";
}

/** In the order of `words.hood.steps`. */
const STEPS: Step[] = [
  { path: "M246 148H476", at: [288, 118], carries: "command" },
  { path: "M476 196H246", at: [288, 226], carries: "command" },
  { path: "M246 360H476", at: [288, 326], carries: "command" },
  { path: "M562 520V600V520", at: [346, 560], carries: "fact" },
  { path: "M1040 218V266H650V302", at: [780, 242], carries: "fact" },
  { path: "M748 372H938", at: [780, 342], carries: "command" },
  { path: "M938 468H748", at: [780, 498], carries: "fact" },
  { path: "M476 468H246", at: [288, 434], carries: "fact" },
  { path: "M666 520V600", at: [692, 566], carries: "fact" },
];

/** A path that goes down and comes back up. */
const BACK_AND_FORTH = /^(M\d+ \d+V\d+)V\d+$/;

export function showHood(words: Words, rendering: Rendering): void {
  const { title, lead, steps } = words.hood;
  const svg = draw("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, "aria-hidden": "true" });
  drawPlaces(svg, words);
  const caption = make("p");
  let current = 0;
  let spent = 0;

  const marks = STEPS.map(({ path, at: [x, y] }, index) => {
    const group = draw("g", { class: "step" }, svg);
    // A question and its answer take the same way: one line, a head at each end.
    const [, oneWay = path] = path.match(BACK_AND_FORTH) ?? [];
    const line = draw("path", { d: oneWay, class: "arrow", "marker-end": "url(#head)" }, group);
    if (oneWay !== path) set(line, { "marker-start": "url(#head)" });
    const number = draw("g", { class: "number", transform: `translate(${x} ${y})` }, group);
    draw("circle", { r: 14 }, number);
    writeText(
      draw("text", { y: LABEL_BASELINE, "text-anchor": "middle" }, number),
      String(index + 1),
    );
    const label = steps[index]?.[0] ?? "";
    writeText(
      draw(
        "text",
        { x: x + LABEL_OFFSET, y: y + LABEL_BASELINE, class: "step-label", fill: ink("ink") },
        group,
      ),
      label,
    );
    group.addEventListener("click", () => go(index));
    return group;
  });

  const lines = STEPS.map(({ path }) => draw("path", { d: path, fill: "none" }, svg));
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
    const line = lines[current];
    const step = STEPS[current];
    if (!line || !step) return;
    const part = Math.min(1, spent / (STAYS * MOVES));
    const eased = part < 0.5 ? 2 * part * part : 1 - 2 * (1 - part) ** 2;
    const { x, y } = line.getPointAtLength(line.getTotalLength() * eased);
    const command = step.carries === "command";
    set(cube, { transform: poseOf({ x, y, side: 40 }), opacity: command ? 1 : 0 });
    set(fact, { cx: x, cy: y, opacity: command ? 0 : 1 });
  }

  find("hood").replaceChildren(
    make(
      "div.page",
      heading(title, lead),
      make("figure", svg, make("figcaption", caption)),
      make("ol", ...list),
    ),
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
    write(svg, x + width / 2, 40, name, 22, "ink");
    write(svg, x + width / 2, 64, more, 14, "soft");
  };
  zone(0, 262, hood.agentTool, hood.claude, "mist");
  zone(456, 312, "Menisk", hood.menisk, "glass");
  zone(920, 260, hood.machine, hood.systems, "mist");
  draw("rect", { x: 330, y: 588, width: 850, height: 122, rx: 32, fill: ink("mist") }, svg);

  // The agent: a window like those of the agents at work, the command typed in it.
  card(svg, 24, 92, 214, 410);
  code(svg, 44, 124, "claude", 15, "ink");
  draw("path", { d: "M24 140H238", stroke: ink("line"), "stroke-width": 1.5 }, svg);
  code(svg, 44, 176, "$ npm run build", 14, "ink");
  draw("rect", { x: 44, y: 184, width: 9, height: 17, rx: 2, fill: ink("orange") }, svg);

  // Menisk: two blocks of its own colour, shining like the cubes.
  block(svg, 480, 96, 264, 116, "hook", 38);
  block(svg, 480, 310, 264, 198, "run", 52);

  // The system: the bar of the memory section, the command and another one in the share of the large.
  card(svg, 942, 92, 216, 120);
  write(svg, 1050, 128, hood.system, 18, "ink");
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
  write(svg, 1050, 196, used, 13, "soft");

  // The command: the cube that falls everywhere else on the page.
  drawCube("build", { x: 1046, y: 412, side: 150, turn: -4 }, svg);

  // On the disk: the queue window, small, and a file of rules.
  card(svg, 480, 606, 264, 88);
  code(svg, 500, 630, "queue.db", 15, "ink");
  const rows = [
    ["RUN", "runs", "build"],
    ["WAIT", "waits", "tsc"],
  ] as const;
  rows.forEach(([state, hue, command], index) => {
    const y = 656 + index * 24;
    code(svg, 500, y, state, 13, hue);
    draw("rect", { x: 556, y: y - 11, width: 12, height: 12, rx: 3, fill: hueOf(command) }, svg);
    code(svg, 576, y, command, 13, "ink");
  });
  card(svg, 942, 606, 216, 88);
  const page = { d: "M966 624h26l10 10v40h-36z", fill: ink("glass"), stroke: ink("soft") };
  draw("path", { ...page, "stroke-width": 1.5 }, svg);
  code(svg, 1016, 640, "rules.json", 15, "ink");
  code(svg, 1016, 662, '"cost": 6,', 13, "soft");
  code(svg, 1016, 682, '"timeout": 45', 13, "soft");
}

/** A window of the page: a card on its edge. */
function card(svg: Element, x: number, y: number, width: number, height: number): void {
  draw("rect", { x: x + 3, y: y + 7, width, height, rx: 20, fill: ink("card-edge") }, svg);
  draw("rect", { x, y, width, height, rx: 20, fill: ink("card") }, svg);
}

/** A block of Menisk's colour, its edge in the shade and its reflection, like the cubes. */
function block(
  svg: Element,
  x: number,
  y: number,
  width: number,
  height: number,
  name: string,
  size: number,
): void {
  draw("rect", { x: x + 4, y: y + 9, width, height, rx: 28, fill: ink("night") }, svg);
  draw("rect", { x, y, width, height, rx: 28, fill: ink("brand") }, svg);
  const shine = { fill: "none", stroke: ink("brand-shine"), "stroke-linecap": "round" };
  const d = `M${x + 14} ${y + 40}V${y + 32}Q${x + 14} ${y + 14} ${x + 32} ${y + 14}H${x + 46}`;
  draw("path", { d, "stroke-width": 6.5, ...shine }, svg);
  const middle = { x: x + width / 2, y: y + height / 2 + size / 3, "text-anchor": "middle" };
  const label = { ...middle, "font-size": size, fill: ink("on-cube"), class: "block" };
  writeText(draw("text", label, svg), name);
}

function write(svg: Element, x: number, y: number, words: string, size: number, hue: string): void {
  const note = size < 16 ? { class: "note" } : {};
  const text = { x, y, "text-anchor": "middle", "font-size": size, fill: ink(hue), ...note };
  writeText(draw("text", text, svg), words);
}

/** What a terminal or a file shows, from the left. */
function code(svg: Element, x: number, y: number, words: string, size: number, hue: string): void {
  const text = { x, y, "font-size": size, fill: ink(hue), class: "code" };
  writeText(draw("text", text, svg), words);
}
