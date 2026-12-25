import { type Command, drawCube } from "../draw/cube.ts";
import { drawDepths } from "../draw/depths.ts";
import { drawWater } from "../draw/water.ts";
import { poseOf } from "../kit/block.ts";
import { comeIn } from "../kit/coming.ts";
import { find } from "../kit/dom.ts";
import { page } from "../kit/lifetime.ts";
import { set } from "../kit/svg.ts";

/** Where it floats, as a part of the width, and its side. */
const FLOATING: [command: Command, at: number, side: number][] = [
  ["tsc", 0.17, 84],
  ["build", 0.72, 116],
  ["jest", 0.81, 70],
];
const NARROW = 700;

/** Where the page goes under water: cubes follow the waves, half under. The footer is deeper still. */
export function drawSurface(): void {
  drawDepths(find("water"), page.life);
  drawWater(find("bottom"), page.life);
  drawWater(find("water"), page.life, (svg) => {
    const cubes = FLOATING.map(([command, at, side]) => {
      const node = drawCube(command, { x: 0, y: 0, side }, svg);
      return { node, at, side };
    });
    // They fall in the water as the reader comes to it.
    comeIn(
      page,
      svg,
      cubes.map(({ node }) => [node, "above"]),
    );
    return (levelAt, width) => {
      for (const { node, at, side } of cubes) {
        const x = at * width;
        const size = width < NARROW ? side * 0.6 : side;
        const slope = (levelAt(x + 20) - levelAt(x - 20)) / 40;
        const turn = Math.atan(slope) * (180 / Math.PI) * 2;
        set(node, { transform: poseOf({ x, y: levelAt(x) - size * 0.14, side: size, turn }) });
      }
    };
  });
}
