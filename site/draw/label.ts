import { writeText } from "../dom.ts";
import { type Attributes, draw } from "./svg.ts";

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

/** The length of a label's word, which page.css fits to the face of a cube: the word's own fact, no size. */
export const LETTERS = "--letters";

/** A centred label: at `x` and `y` (the line it stands on), and no other position. */
export function drawLabel(parent: Element, voice: Label, attributes: Attributes, words = "") {
  const text = draw("text", { ...attributes, class: voice }, parent);
  writeText(text, words);
  return text;
}
