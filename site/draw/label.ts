/**
 * The texts of a drawing that stand on the line they are written at, however big their letters: page.css drops their
 * baseline by a third of their letters (`--label-drop`), so code gives the line and never an offset of its own. A
 * cube's label is one more, by command (`cubeLabel`, site/draw/cube.ts).
 */
export const LABELS = {
  hook: "hook-label",
  run: "run-label",
  stepNumber: "step-number",
  step: "step-label",
  glassNumber: "glass-number",
  glassReading: "glass-reading",
  badge: "badge-label",
} as const;
