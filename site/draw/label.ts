import { writeText } from "../kit/dom.ts";
import { draw } from "../kit/svg.ts";

/**
 * The texts of a drawing that stand on the line they are written at, however big their letters: page.css drops their
 * baseline by a third of their letters (`--label-drop`), so code gives the line and never an offset of its own. Every
 * such text is drawn by `drawLabel`, which takes its class from this list only.
 */
export const LABELS = {
  hook: "hook-label",
  run: "run-label",
  stepNumber: "step-number",
  step: "step-label",
  glassNumber: "glass-number",
  glassReading: "glass-reading",
  badge: "badge-label",
  cube: "cube-label",
} as const;
export type Label = (typeof LABELS)[keyof typeof LABELS];

/** What a label may carry to place and colour it: its line and its anchor, never an offset of its own. */
export const LABEL_ATTRIBUTES = ["x", "y", "text-anchor", "fill", "opacity"] as const;

/**
 * The custom properties of a label: the facts page.css fits a cube's label from, written by `drawLabel` alone. The
 * length of the word (`--letters`) and the side of the face that carries it (`--face`, in the units of the drawing).
 */
export const LETTERS = "--letters";
export const FACE = "--face";

/** All that a caller may give a label: the closed list of its attributes, and the two facts of its fit. */
export type LabelAttributes = Partial<
  Record<(typeof LABEL_ATTRIBUTES)[number], string | number>
> & {
  letters?: number;
  face?: number;
};

/** A centred label: at `x` and `y` (the line it stands on), and no other position. */
export function drawLabel(parent: Element, voice: Label, attributes: LabelAttributes, words = "") {
  const { letters, face, ...placed } = attributes;
  const facts = [
    ...(letters === undefined ? [] : [`${LETTERS}: ${letters}`]),
    ...(face === undefined ? [] : [`${FACE}: ${face}`]),
  ];
  const style = facts.length > 0 ? { style: facts.join("; ") } : {};
  const text = draw("text", { ...placed, ...style, class: voice }, parent);
  writeText(text, words);
  return text;
}
