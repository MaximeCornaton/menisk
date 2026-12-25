// The solid block in volume: a face, its edge in the shade below, a reflection, and a word on it. Its hues are those of
// scale.css.
import { labeller } from "./label.ts";
import { draw, ink } from "./svg.ts";

export const HUES = ["violet", "orange", "yellow", "pink", "green"] as const;
export type Hue = (typeof HUES)[number];

/** What is written on a hue: dark on the light one. */
export const onHue = (hue: Hue): string => ink(hue === "yellow" ? "on-yellow" : "on-cube");

/** The voices of the word of a block: the one of a block among others, whose letters fit its face, and of a badge. */
export const BLOCK_LABELS = { cube: "cube-label", badge: "badge-label" } as const;
export type BlockLabel = (typeof BLOCK_LABELS)[keyof typeof BLOCK_LABELS];

const drawWord = labeller<BlockLabel>();

/** The face is 100 wide, around the origin; its edge goes down and a little to the right. */
export const SIDE = 100;
const EDGE =
  "M48-32.400L54-17.400A28 28 0 0 1 56-7V37A28 28 0 0 1 28 65H-16A28 28 0 0 1-42 47.400L-48 32.400Z";
/** What a block covers with its edge, from the upper left corner of its face. */
const COVERS = { width: 107, height: 116 };

export interface Pose {
  /** The centre of the face. */
  x: number;
  y: number;
  side: number;
  turn?: number;
}

export const poseOf = ({ x, y, side, turn = 0 }: Pose) =>
  `translate(${x} ${y}) rotate(${turn}) scale(${side / SIDE})`;

/** A block of a hue, with a word on it when it has `label`: its words and the voice that gives them their size. */
export function drawBlock(
  hue: Hue,
  label: [words: string, voice: BlockLabel] | undefined,
  pose: Pose,
  parent: Element,
): SVGGElement {
  const block = draw("g", { transform: poseOf(pose) }, parent);
  draw("path", { d: EDGE, fill: ink(`${hue}-edge`) }, block);
  const face = { x: -SIDE / 2, y: -SIDE / 2, width: SIDE, height: SIDE, rx: 28, fill: ink(hue) };
  draw("rect", face, block);
  const shine = { fill: "none", stroke: ink(`${hue}-shine`), "stroke-linecap": "round" };
  draw("path", { d: "M-38-12V-20Q-38-38-20-38H-8", "stroke-width": 6.5, ...shine }, block);
  if (label) {
    const [words, voice] = label;
    drawWord(
      block,
      voice,
      { "text-anchor": "middle", fill: onHue(hue), letters: words.length, face: SIDE },
      words,
    );
  }
  return block;
}

/**
 * A block alone in its own drawing, to put in a line of text or in a row: `side` is the side of its face in pixels,
 * `fill` draws it at the origin.
 */
export function ownDrawing(side: number, fill: (svg: SVGSVGElement, pose: Pose) => void) {
  const own = draw("svg", {
    viewBox: `${-SIDE / 2} ${-SIDE / 2} ${COVERS.width} ${COVERS.height}`,
    width: (side * COVERS.width) / SIDE,
    height: (side * COVERS.height) / SIDE,
  });
  fill(own, { x: 0, y: 0, side: SIDE });
  return own;
}

/** A block alone, with a word of its own, as a badge. */
export const blockAlone = (hue: Hue, label: string, side: number): SVGSVGElement =>
  ownDrawing(side, (own, pose) => drawBlock(hue, [label, BLOCK_LABELS.badge], pose, own));
