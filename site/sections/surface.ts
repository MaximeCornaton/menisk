import { find } from "../dom.ts";
import { type Command, drawCube } from "../draw/cube.ts";
import { drawMeniscus } from "../draw/meniscus.ts";
import { draw, ink } from "../draw/svg.ts";

const HEIGHT = 220;
const LEVEL = 130;
const FLOATING: [command: Command, x: number, side: number, turn: number][] = [
  ["build", 80, 118, -8],
  ["jest", 206, 76, 9],
];

/** What floats where the page goes under water: the logo, at the size of the page. */
export function drawSurface(): void {
  find("surface").before(drawMeniscus());
  const svg = draw("svg", { viewBox: `0 0 270 ${HEIGHT}` }, find("surface"));
  for (const [command, x, side, turn] of FLOATING) {
    drawCube(command, { x, y: LEVEL - side * 0.2, side, turn }, svg);
  }
  const under = { x: 0, y: LEVEL, width: 270, height: HEIGHT - LEVEL };
  draw("rect", { ...under, fill: ink("paper"), opacity: 0.88 }, svg);
}
