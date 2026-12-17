import { find, make } from "../dom.ts";
import { type Command, drawCube } from "../draw/cube.ts";
import { drawScale } from "../draw/scale.ts";
import { draw, ink } from "../draw/svg.ts";
import type { Words } from "../text/words.ts";

/** Pixels of the side of a cube of one GB. Water and cubes share it: both are memory. */
const GB = 48;
const HEIGHT = 262;

const GLASS = { left: 14, width: 216, memory: 16, wall: 10 };
const BOTTOM = HEIGHT - 12;
const levelOf = (memory: number) => BOTTOM - (memory * GB * GB) / GLASS.width;
const RIM = levelOf(GLASS.memory) - 12;

/** The three drawings stand on one ground, at one scale: their widths add up to the page. */
const DRAWINGS: { width: number; fill: (svg: SVGSVGElement, words: Words) => void }[] = [
  {
    width: 320,
    fill: (svg, words) => {
      const size = 0.72;
      const place = `translate(-46 ${HEIGHT - 355 * size}) scale(${size})`;
      drawScale("build", words.gigabytes(3.2), draw("g", { transform: place }, svg));
    },
  },
  {
    width: 440,
    fill: (svg) => {
      drawGlass(svg, 8, (level) => {
        float(svg, "tsc", 4, 66, level, -5);
        float(svg, "jest", 1.9, 162, level, 6);
      });
      stand(svg, "build", 3.2, 258);
      stand(svg, "vitest", 1.9, 358);
    },
  },
  {
    width: 300,
    fill: (svg) => {
      drawGlass(svg, 13.6, (level) => float(svg, "tsc", 4, 122, level, -4));
      stand(svg, "jest", 1.6, 236);
    },
  },
];

export function showHow(words: Words): void {
  const steps = words.how.steps.map(([name = "", what = ""], index) => {
    const step = make("li", make("h3", name), make("p", what));
    const drawing = DRAWINGS[index];
    if (drawing) {
      const svg = draw("svg", { viewBox: `0 0 ${drawing.width} ${HEIGHT}`, "aria-hidden": "true" });
      svg.style.setProperty("--width", `${drawing.width}px`);
      drawing.fill(svg, words);
      step.prepend(svg);
    }
    return step;
  });
  const list = make("ol", ...steps);
  list.style.gridTemplateColumns = DRAWINGS.map(({ width }) => `${width}fr`).join(" ");
  find("how").replaceChildren(make("div.page", make("h2", words.how.title), list));
}

/** A cube on the ground, its left side at `left`. */
function stand(svg: SVGSVGElement, command: Command, memory: number, left: number): void {
  const side = Math.sqrt(memory) * GB;
  // Its edge, 15 hundredths of the side, touches the ground.
  drawCube(command, { x: left + side / 2, y: HEIGHT - side * 0.65, side }, svg);
}

/** A cube in the water: its name stays above. */
function float(
  svg: SVGSVGElement,
  command: Command,
  memory: number,
  x: number,
  level: number,
  turn: number,
): void {
  const side = Math.sqrt(memory) * GB;
  drawCube(command, { x, y: level - side * 0.16, side, turn }, svg);
}

/** A glass of 16 GB with water up to `memory`; `fill` puts in what the water covers. */
function drawGlass(svg: SVGSVGElement, memory: number, fill: (level: number) => void): void {
  const { left, width, wall } = GLASS;
  const right = left + width;
  const level = levelOf(memory);
  const inside = `M${left} ${RIM}V${BOTTOM - 16}Q${left} ${BOTTOM} ${left + 16} ${BOTTOM}H${right - 16}Q${right} ${BOTTOM} ${right} ${BOTTOM - 16}V${RIM}Z`;
  // The meniscus: water climbs a little along the glass.
  const water = `M${left} ${level - 6}Q${left + 6} ${level + 3} ${left + 40} ${level + 3}H${right - 40}Q${right - 6} ${level + 3} ${right} ${level - 6}V${BOTTOM - 16}Q${right} ${BOTTOM} ${right - 16} ${BOTTOM}H${left + 16}Q${left} ${BOTTOM} ${left} ${BOTTOM - 16}Z`;
  draw("path", { d: inside, fill: ink("glass") }, svg);
  fill(level);
  draw("path", { d: water, fill: ink("water"), opacity: 0.84 }, svg);

  const [outerLeft, outerRight, base] = [left - wall / 2, right + wall / 2, BOTTOM + wall / 2];
  const glass = `M${outerLeft} ${RIM}V${base - 20}Q${outerLeft} ${base} ${outerLeft + 20} ${base}H${outerRight - 20}Q${outerRight} ${base} ${outerRight} ${base - 20}V${RIM}`;
  const line = { fill: "none", "stroke-linecap": "round" };
  draw("path", { d: glass, stroke: ink("glass-2"), "stroke-width": wall, ...line }, svg);
  for (const mark of [4, 8, 12, 16]) {
    const d = `M${left + 10} ${levelOf(mark)}h${mark === GLASS.memory ? 24 : 14}`;
    draw("path", { d, stroke: ink("paper"), "stroke-width": 3, opacity: 0.9, ...line }, svg);
  }
}
