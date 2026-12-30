// What a drawing of a path through several places is made of: its steps, each with its number and its words, and the
// blocks they go to. Which steps and which blocks is said by the section that draws.
import { draw, ink, set } from "../kit/svg.ts";
import { drawLabel, LABELS, type Label } from "./label.ts";
import { type Point, pathOf } from "./way.ts";

/** A step's words stand this far at the right of its number. */
const LABEL_OFFSET = 23;
/** A block's edge shows this far at its right and below it. */
const BLOCK_EDGE = { x: 4, y: 9 };
const BLOCK_ROUND = 28;
/** The reflection of a block: from its corner, the stroke goes up, bends and goes along. */
const SHINE = { start: 40, rise: 32, corner: 14, curve: 32, end: 46 };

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

/** A block of Menisk's colour, its edge in the shade and its reflection, like the cubes. */
export function drawMeniskBlock(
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
