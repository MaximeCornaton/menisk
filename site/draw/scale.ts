import { type Command, drawCube } from "./cube.ts";
import { draw, ink } from "./svg.ts";

const BODY =
  "M108 232H316Q332 232 335 247L349 322Q352 342 332 342H92Q72 342 75 322L89 247Q92 232 108 232Z";
const SIDE =
  "M349 322Q352 342 332 342H92Q84 342 80 339L86 349Q90 351 97 351H337Q357 351 354 331L340 256L335 247Z";

/** A kitchen scale with a command on it. 424 wide, its feet at 355. */
export function drawScale(command: Command, weight: string, parent: Element): void {
  const glint = { fill: "none", stroke: ink("paper"), "stroke-linecap": "round", opacity: 0.9 };
  for (const x of [104, 290]) {
    draw("rect", { x, y: 340, width: 34, height: 15, rx: 6, fill: ink("glass-3") }, parent);
  }
  draw("path", { d: SIDE, fill: ink("glass-3") }, parent);
  draw("path", { d: BODY, fill: ink("glass-2") }, parent);
  draw("path", { d: "M89 300L97 258Q100 246 112 246H128", "stroke-width": 6, ...glint }, parent);

  draw("rect", { x: 140, y: 258, width: 144, height: 60, rx: 16, fill: ink("night") }, parent);
  const figures = { x: 212, y: 299, "text-anchor": "middle", "font-size": 32, fill: ink("sky") };
  draw("text", figures, parent).textContent = weight;

  draw("path", { d: "M194 200H230V236H194Z", fill: ink("glass-3") }, parent);
  const tray = "M86 188Q88 214 124 214H300Q336 214 338 188Z";
  draw("path", { d: tray, fill: ink("glass-3") }, parent);
  draw("rect", { x: 70, y: 176, width: 284, height: 20, rx: 10, fill: ink("glass-2") }, parent);
  draw("path", { d: "M84 183H150", "stroke-width": 5, ...glint }, parent);
  drawCube(command, { x: 208, y: 101, side: 120, turn: -4 }, parent);
}
