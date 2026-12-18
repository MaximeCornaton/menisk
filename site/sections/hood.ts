import { find, heading, make, whileSeen } from "../dom.ts";
import { drawCube, poseOf } from "../draw/cube.ts";
import { draw, ink, set } from "../draw/svg.ts";
import type { Words } from "../text/words.ts";

const WIDTH = 1180;
const HEIGHT = 690;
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
  { path: "M562 520V600V520", at: [346, 566], carries: "fact" },
  { path: "M1040 218V266H650V302", at: [780, 242], carries: "fact" },
  { path: "M748 372H938", at: [780, 342], carries: "command" },
  { path: "M938 468H748", at: [780, 498], carries: "fact" },
  { path: "M476 468H246", at: [288, 434], carries: "fact" },
  { path: "M666 520V600", at: [692, 566], carries: "fact" },
];

/** A path that goes down and comes back up. */
const BACK_AND_FORTH = /^(M\d+ \d+V\d+)V\d+$/;

type Look = { fill: string; edge: string; ink?: string; soft?: string };
const PAPER: Look = { fill: "card", edge: "card-edge" };
const MENISK: Look = { fill: "brand", edge: "night", ink: "on-cube", soft: "on-cube" };
const COMMAND: Look = { fill: "orange", edge: "orange-edge", ink: "on-cube", soft: "on-cube" };

export function showHood(words: Words): void {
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
    draw("text", { y: 5, "text-anchor": "middle", "font-size": 15 }, number).textContent = String(
      index + 1,
    );
    const label = steps[index]?.[0] ?? "";
    draw("text", { x: x + 23, y: y + 5, "font-size": 15, fill: ink("ink") }, group).textContent =
      label;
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
  whileSeen(svg, (elapsed) => {
    spent += elapsed;
    if (spent > STAYS) go((current + 1) % STEPS.length);
    else paint();
  });
}

/** Who is there: the agent, Menisk, the machine, and what is on its disk. */
function drawPlaces(svg: Element, { hood }: Words): void {
  const head = { id: "head", viewBox: "0 0 10 10", refX: 8, refY: 5, orient: "auto-start-reverse" };
  const marker = draw(
    "marker",
    { ...head, markerWidth: 7, markerHeight: 7 },
    draw("defs", {}, svg),
  );
  draw("path", { d: "M0 0L10 5L0 10Z", fill: "context-stroke" }, marker);

  const zone = (x: number, width: number, name: string, more: string, fill: string) => {
    draw("rect", { x, y: 0, width, height: 536, rx: 28, fill: ink(fill) }, svg);
    write(svg, x + width / 2, 40, name, 22, "ink");
    write(svg, x + width / 2, 64, more, 14, "soft");
  };
  zone(0, 262, hood.agentTool, hood.claude, "mist");
  zone(456, 312, "Menisk", hood.menisk, "glass");
  zone(920, 260, hood.machine, hood.systems, "mist");
  draw("rect", { x: 330, y: 594, width: 850, height: 96, rx: 28, fill: ink("mist") }, svg);

  box(svg, 24, 92, 214, 410, hood.agent, ["npm run build"], PAPER);
  box(svg, 480, 92, 264, 124, "menisk hook", hood.hook, PAPER);
  box(svg, 480, 306, 264, 206, "menisk run", hood.run, MENISK);
  box(svg, 942, 92, 216, 120, hood.system, hood.reads, PAPER);
  box(svg, 942, 330, 216, 180, hood.command, ["npm run build"], COMMAND);
  box(svg, 480, 606, 264, 70, "queue.db", hood.queue, PAPER);
  box(svg, 942, 606, 216, 70, "rules.json", hood.rules, PAPER);
}

function box(
  svg: Element,
  x: number,
  y: number,
  width: number,
  height: number,
  name: string,
  lines: readonly string[],
  { fill, edge, ink: strong = "ink", soft = "soft" }: Look,
): void {
  draw("rect", { x: x + 3, y: y + 7, width, height, rx: 20, fill: ink(edge) }, svg);
  draw("rect", { x, y, width, height, rx: 20, fill: ink(fill) }, svg);
  const middle = x + width / 2;
  const top = y + height / 2 - lines.length * 11 + 6;
  write(svg, middle, top, name, 20, strong);
  lines.forEach((line, index) => {
    write(svg, middle, top + 25 + index * 21, line, 14.5, soft);
  });
}

function write(svg: Element, x: number, y: number, words: string, size: number, hue: string): void {
  const note = size < 16 ? { class: "note" } : {};
  const text = { x, y, "text-anchor": "middle", "font-size": size, fill: ink(hue), ...note };
  draw("text", text, svg).textContent = words;
}
