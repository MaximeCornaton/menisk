import { BLOCK_LABELS, drawBlock, type Hue, ownDrawing, type Pose } from "../kit/block.ts";
import { ink } from "../kit/svg.ts";

/** The commands the page draws, in the order of their cubes. */
export const COMMANDS = ["build", "tsc", "jest", "vitest", "eslint"] as const;
export type Command = (typeof COMMANDS)[number];

const HUE_OF = {
  build: "orange",
  tsc: "violet",
  jest: "yellow",
  vitest: "pink",
  eslint: "green",
} as const satisfies Record<Command, Hue>;

export const hueOf = (command: Command) => ink(HUE_OF[command]);

/** GB that the commands of the page need. */
export const MEMORY: Record<Command, number> = {
  build: 4.8,
  tsc: 4,
  vitest: 3.6,
  jest: 3.1,
  eslint: 1.9,
};

/** What an agent types for each command. */
export const TYPED: Record<Command, string> = {
  build: "npm run build",
  tsc: "npx tsc --noEmit",
  vitest: "npx vitest run",
  jest: "npx jest",
  eslint: "npx eslint .",
};

/** Pixels of the side of a cube of one GB, in every drawing at full size but the balance, whose pans set its own. */
const SIDE_OF_ONE_GB = 41;
export const sideOf = (memory: number) => SIDE_OF_ONE_GB * Math.sqrt(memory);

/** A command is a cube, and the area of its face is the memory it takes. */
export function drawCube(command: Command, pose: Pose, parent: Element, named = true): SVGGElement {
  return drawBlock(HUE_OF[command], named ? [command, BLOCK_LABELS.cube] : undefined, pose, parent);
}

/** A cube alone in its own drawing, to put in a line of text or in a row. */
export const cubeAlone = (command: Command, side: number, named: boolean): SVGSVGElement =>
  ownDrawing(side, (own, pose) => drawCube(command, pose, own, named));
