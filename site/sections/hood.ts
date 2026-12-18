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
  /** The boxes it joins. */
  places: string[];
}

/** In the order of `words.hood.steps`. */
const STEPS: Step[] = [
  { path: "M246 148H476", at: [288, 118], carries: "command", places: ["agent", "hook"] },
  { path: "M476 196H246", at: [288, 226], carries: "command", places: ["hook", "agent"] },
  { path: "M246 360H476", at: [288, 326], carries: "command", places: ["agent", "run"] },
  { path: "M562 520V600V520", at: [346, 566], carries: "fact", places: ["run", "queue"] },
  { path: "M1040 218V266H650V302", at: [780, 242], carries: "fact", places: ["system", "run"] },
  { path: "M748 372H938", at: [780, 342], carries: "command", places: ["run", "command"] },
  { path: "M938 468H748", at: [780, 498], carries: "fact", places: ["command", "run"] },
  { path: "M476 468H246", at: [288, 434], carries: "fact", places: ["run", "agent"] },
  { path: "M666 520V600", at: [692, 566], carries: "fact", places: ["run", "rules"] },
];

/** A path that goes down and comes back up. */
const BACK_AND_FORTH = /^(M\d+ \d+V\d+)V\d+$/;

type Look = { fill: string; edge: string; ink?: string; soft?: string };
const PAPER: Look = { fill: "card", edge: "card-edge" };
const MENISK: Look = { fill: "brand", edge: "night", ink: "on-cube", soft: "on-cube" };
const COMMAND: Look = { fill: "orange", edge: "orange-edge", ink: "on-cube", soft: "on-cube" };

/** The trial: `?hood=a|b|c` picks one of the looks of this section. */
const LOOK = new URLSearchParams(location.search).get("hood") ?? "";

export function showHood(words: Words): void {
  const { title, lead, steps } = words.hood;
  const svg = draw("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, "aria-hidden": "true" });
  const { places, water } = drawPlaces(svg, words);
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
    draw("rect", { x: -14, y: -11, width: 28, height: 28, rx: 8, class: "badge-edge" }, number);
    draw("rect", { x: -14, y: -14, width: 28, height: 28, rx: 8, class: "badge" }, number);
    draw("circle", { r: 14, class: "dot" }, number);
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
    for (const [id, place] of places) {
      place.classList.toggle("lit", STEPS[index]?.places.includes(id) ?? false);
    }
    // The command is in the water from its start to its end.
    water?.(index >= 5 && index <= 7 ? 60 : 0);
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

  const figure = make("figure", svg, make("figcaption", caption));
  const section = find("hood");
  if (LOOK) section.dataset.look = LOOK;
  if (LOOK === "b") figure.classList.add("night");
  // A: it plays once, and can be played again.
  const once = LOOK === "a";
  let over = false;
  const replay = make("button.replay", "Replay");
  replay.setAttribute("type", "button");
  replay.hidden = true;
  replay.addEventListener("click", () => {
    over = false;
    replay.hidden = true;
    go(0);
  });
  if (once) figure.append(replay);
  section.replaceChildren(make("div.page", heading(title, lead), figure, make("ol", ...list)));
  go(0);
  whileSeen(svg, (elapsed) => {
    water?.tick(elapsed);
    if (over) return;
    spent += elapsed;
    if (spent <= STAYS) paint();
    else if (once && current === STEPS.length - 1) {
      over = true;
      replay.hidden = false;
      for (const mark of marks) mark.classList.remove("now");
      for (const [, place] of places) place.classList.remove("lit");
    } else go((current + 1) % STEPS.length);
  });
}

type Water = ((raise: number) => void) & { tick: (elapsed: number) => void };

/** Who is there: the agent, Menisk, the machine, and what is on its disk. */
function drawPlaces(
  svg: Element,
  { hood }: Words,
): { places: Map<string, Element>; water?: Water } {
  const head = { id: "head", viewBox: "0 0 10 10", refX: 8, refY: 5, orient: "auto-start-reverse" };
  const defs = draw("defs", {}, svg);
  const marker = draw("marker", { ...head, markerWidth: 7, markerHeight: 7 }, defs);
  draw("path", { d: "M0 0L10 5L0 10Z", fill: "context-stroke" }, marker);

  const zone = (
    x: number,
    width: number,
    name: string,
    more: string,
    fill: string,
    kind: string,
  ) => {
    draw(
      "rect",
      { x, y: 0, width, height: 536, rx: 28, fill: ink(fill), class: `zone ${kind}` },
      svg,
    );
    write(svg, x + width / 2, 40, name, 22, "ink", "zone-name");
    write(svg, x + width / 2, 64, more, 14, "soft");
  };
  zone(0, 262, hood.agentTool, hood.claude, "mist", "agent");
  zone(456, 312, "Menisk", hood.menisk, "glass", "menisk");
  let water: Water | undefined;
  if (LOOK === "c") water = drawGlass(svg, defs, hood.machine, hood.systems);
  else zone(920, 260, hood.machine, hood.systems, "mist", "machine");
  draw(
    "rect",
    { x: 330, y: 594, width: 850, height: 96, rx: 28, fill: ink("mist"), class: "zone files" },
    svg,
  );

  const places = new Map<string, Element>();
  const put = (
    id: string,
    x: number,
    y: number,
    width: number,
    height: number,
    name: string,
    lines: readonly string[],
    look: Look,
  ) => {
    places.set(id, box(svg, x, y, width, height, name, lines, look, id));
  };
  put("agent", 24, 92, 214, 410, hood.agent, ["npm run build"], PAPER);
  put("hook", 480, 92, 264, 124, "menisk hook", hood.hook, PAPER);
  put("run", 480, 306, 264, 206, "menisk run", hood.run, MENISK);
  put("system", 942, 92, 216, 120, hood.system, hood.reads, PAPER);
  put("command", 942, 330, 216, 180, hood.command, ["npm run build"], COMMAND);
  put("queue", 480, 606, 264, 70, "queue.db", hood.queue, PAPER);
  put("rules", 942, 606, 216, 70, "rules.json", hood.rules, PAPER);
  return { places, water };
}

/** The machine as the glass of the first screen: its water rises while the command runs. */
function drawGlass(svg: Element, defs: Element, name: string, more: string): Water {
  const outline = "M920 0L934 516Q936 536 958 536H1142Q1164 536 1166 516L1180 0Z";
  const clip = draw("clipPath", { id: "machine-glass" }, defs);
  draw("path", { d: outline }, clip);
  draw("path", { d: outline, fill: ink("mist"), class: "zone machine" }, svg);
  const inside = draw("g", { "clip-path": "url(#machine-glass)" }, svg);
  const far = draw("path", { fill: ink("glass-3"), opacity: 0.6 }, inside);
  const near = draw("path", { fill: ink("sky"), opacity: 0.75 }, inside);
  draw("path", { d: outline, fill: "none", class: "wall" }, svg);
  draw("ellipse", { cx: 1050, cy: 4, rx: 128, ry: 10, fill: "none", class: "wall" }, svg);
  write(svg, 1050, 40, name, 22, "ink", "zone-name");
  write(svg, 1050, 64, more, 14, "soft");
  let time = 0;
  let level = 340;
  let goal = 340;
  const surface = (shift: number, phase: number) => {
    const points: string[] = [];
    for (let x = 912; x <= 1190; x += 10) {
      const wave = Math.sin(x / 38 + time / 700 + phase) * 5 + Math.sin(x / 17 - time / 900) * 2;
      points.push(`${x} ${(level + shift + wave).toFixed(1)}`);
    }
    return `M${points.join("L")}V540H912Z`;
  };
  const paint = () => {
    set(far, { d: surface(-8, 2) });
    set(near, { d: surface(0, 0) });
  };
  paint();
  const water = ((raise: number) => {
    goal = 340 - raise;
  }) as Water;
  water.tick = (elapsed) => {
    time += elapsed;
    level += (goal - level) * Math.min(1, elapsed / 400);
    paint();
  };
  return water;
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
  id: string,
): Element {
  const place = draw("g", { class: `place ${id}` }, svg);
  draw(
    "rect",
    { x: x + 3, y: y + 7, width, height, rx: 20, fill: ink(edge), class: "edge" },
    place,
  );
  draw("rect", { x, y, width, height, rx: 20, fill: ink(fill), class: "face" }, place);
  const middle = x + width / 2;
  const top = y + height / 2 - lines.length * 11 + 6;
  write(place, middle, top, name, 20, strong, "title");
  lines.forEach((line, index) => {
    write(place, middle, top + 25 + index * 21, line, 14.5, soft);
  });
  return place;
}

function write(
  svg: Element,
  x: number,
  y: number,
  words: string,
  size: number,
  hue: string,
  kind = "",
): void {
  const note = size < 16 ? { class: "note" } : kind ? { class: kind } : {};
  const text = { x, y, "text-anchor": "middle", "font-size": size, fill: ink(hue), ...note };
  draw("text", text, svg).textContent = words;
}
