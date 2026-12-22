import { writeText } from "../dom.ts";
import { draw, ink } from "./svg.ts";

/** The commands the page draws, in the order of their cubes. */
export const COMMANDS = ["build", "tsc", "jest", "vitest", "eslint"] as const;
export type Command = (typeof COMMANDS)[number];

const HUES = {
  build: "orange",
  tsc: "violet",
  jest: "yellow",
  vitest: "pink",
  eslint: "green",
} as const satisfies Record<Command, string>;

export const hueOf = (command: Command) => ink(HUES[command]);

/** GB that the commands of the page need. */
export const MEMORY: Record<Command, number> = {
  build: 4.8,
  tsc: 4,
  vitest: 3.6,
  jest: 3.1,
  eslint: 1.9,
};

/** Pixels of the side of a cube of one GB, in every drawing at full size. */
const SIDE_OF_ONE_GB = 41;
export const sideOf = (memory: number) => SIDE_OF_ONE_GB * Math.sqrt(memory);

/** The face is 100 wide, around the origin; its edge goes down and a little to the right. */
const SIDE = 100;
const EDGE =
  "M48-32.400L54-17.400A28 28 0 0 1 56-7V37A28 28 0 0 1 28 65H-16A28 28 0 0 1-42 47.400L-48 32.400Z";

export interface Pose {
  /** The centre of the face. */
  x: number;
  y: number;
  side: number;
  turn?: number;
}

export const poseOf = ({ x, y, side, turn = 0 }: Pose) =>
  `translate(${x} ${y}) rotate(${turn}) scale(${side / SIDE})`;

/** A command is a cube, and the area of its face is the memory it takes. */
export function drawCube(command: Command, pose: Pose, parent: Element, named = true): SVGGElement {
  return drawBlock(HUES[command], named ? command : "", pose, parent);
}

type Hue = (typeof HUES)[Command];

/** The longer the word, the smaller its letters: the size of each class is in page.css. */
function labelClass(label: string): string {
  return label.length > 5
    ? "cube-label-xs"
    : label.length > 4
      ? "cube-label-s"
      : label.length > 2
        ? "cube-label-m"
        : "cube-label-l";
}

function drawBlock(hue: Hue, label: string, pose: Pose, parent: Element): SVGGElement {
  const cube = draw("g", { transform: poseOf(pose) }, parent);
  draw("path", { d: EDGE, fill: ink(`${hue}-edge`) }, cube);
  draw("rect", { x: -50, y: -50, width: SIDE, height: SIDE, rx: 28, fill: ink(hue) }, cube);
  const shine = { fill: "none", stroke: ink(`${hue}-shine`), "stroke-linecap": "round" };
  draw("path", { d: "M-38-12V-20Q-38-38-20-38H-8", "stroke-width": 6.5, ...shine }, cube);
  if (label) {
    const fill = ink(hue === "yellow" ? "on-yellow" : "on-cube");
    const text = { "text-anchor": "middle", fill, class: labelClass(label) };
    writeText(draw("text", text, cube), label);
  }
  return cube;
}

/** A cube alone in its own drawing, to put in a line of text or in a row. */
export function cubeAlone(command: Command, side: number, named: boolean): SVGSVGElement {
  const own = draw("svg", { viewBox: "-50 -50 107 116", width: side * 1.07, height: side * 1.16 });
  drawCube(command, { x: 0, y: 0, side: SIDE }, own, named);
  return own;
}

/** The same cube with a word of its own. */
export function blockAlone(hue: Hue, label: string, side: number): SVGSVGElement {
  const own = draw("svg", { viewBox: "-50 -50 107 116", width: side * 1.07, height: side * 1.16 });
  drawBlock(hue, label, { x: 0, y: 0, side: SIDE }, own);
  return own;
}
