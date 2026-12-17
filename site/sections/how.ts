import { find, make } from "../dom.ts";
import { type Command, drawCube, MEMORY, sideOf } from "../draw/cube.ts";
import { drawScale } from "../draw/scale.ts";
import { draw, ink } from "../draw/svg.ts";
import { CENTRE, drawGlass, FOOT, levelOf } from "../scene/glass.ts";
import { SYSTEM } from "../scene/scene.ts";
import type { Words } from "../text/words.ts";

/** Every drawing is as high as what it shows, down to the ground and a little under it. */
const GROUND = 278;
const BOTTOM = GROUND + 8;
const INSIDE: Command[] = ["tsc", "jest"];

/** One command weighed, some that wait, two that run: read from left to right, on one ground. */
const MOMENTS: { width: number; top: number; fill: (svg: SVGSVGElement, words: Words) => void }[] =
  [
    {
      width: 330,
      top: 20,
      fill: (svg, { gigabytes }) => {
        const size = sideOf(MEMORY.build) / 120;
        const place = `translate(${-70 * size} ${GROUND - 355 * size}) scale(${size})`;
        drawScale("build", gigabytes(MEMORY.build), draw("g", { transform: place }, svg));
      },
    },
    {
      width: 350,
      top: 170,
      fill: (svg) => {
        let left = 0;
        for (const command of ["vitest", "eslint", "build"] as const) {
          const side = sideOf(MEMORY[command]);
          // The edge of a cube, 15 hundredths of its side, touches the ground.
          drawCube(command, { x: left + side / 2, y: GROUND - side * 0.65, side }, svg);
          left += side + 16;
        }
      },
    },
    {
      width: 380,
      top: 0,
      fill: (svg, { gigabytes }) => {
        const place = `translate(60 ${GROUND - FOOT - 15})`;
        const glass = drawGlass(draw("g", { transform: place }, svg));
        const level = levelOf(INSIDE.reduce((sum, command) => sum + MEMORY[command], SYSTEM));
        INSIDE.forEach((command, index) => {
          const side = sideOf(MEMORY[command]);
          const pose = { x: CENTRE + (index ? 46 : -42), y: level - side * 0.18, side };
          drawCube(command, { ...pose, turn: index ? 7 : -8 }, glass.inside);
        });
        glass.read(gigabytes);
        glass.pour(level, 1);
      },
    },
  ];

export function showHow(words: Words): void {
  const { title, steps } = words.how;
  const moments = steps.map(([name = "", what = ""], index) => {
    const step = make("li", make("h3", name), make("p", what));
    const moment = MOMENTS[index];
    if (moment) {
      const { width, top } = moment;
      const viewBox = `0 ${top} ${width} ${BOTTOM - top}`;
      const svg = draw("svg", { viewBox, "aria-hidden": "true" });
      svg.style.setProperty("--width", `${width}px`);
      const ground = `M0 ${GROUND}H${width}`;
      draw("path", { d: ground, stroke: ink("ink"), "stroke-width": 1.5 }, svg);
      moment.fill(svg, words);
      step.prepend(svg);
    }
    return step;
  });
  const list = make("ol", ...moments);
  list.style.setProperty("--columns", MOMENTS.map(({ width }) => `${width}fr`).join(" "));
  find("how").replaceChildren(make("div.page", make("h2", title), list));
}
