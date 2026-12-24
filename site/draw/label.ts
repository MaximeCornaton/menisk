import { BLOCK_LABELS } from "../kit/block.ts";
import { labeller } from "../kit/label.ts";

/** The voices of the drawings of the page: page.css gives each its size, base.css those of a block. */
export const LABELS = {
  ...BLOCK_LABELS,
  hook: "hook-label",
  run: "run-label",
  stepNumber: "step-number",
  step: "step-label",
  glassNumber: "glass-number",
  glassReading: "glass-reading",
} as const;
export type Label = (typeof LABELS)[keyof typeof LABELS];

export const drawLabel = labeller<Label>();
