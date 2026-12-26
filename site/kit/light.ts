import { keep, kept } from "./kept.ts";

/** By day, by night, or as the system says. */
export const LIGHTS = ["system", "day", "night"] as const;
export type Light = (typeof LIGHTS)[number];

/** The light the reader chose, the system's until then. */
export const lightNow = (): Light => LIGHTS.find((light) => light === kept("light")) ?? "system";

/** The theme holds both values of every colour, and `data-light` says which one counts (scale.css). */
export function shine(light: Light): void {
  document.documentElement.dataset.light = light;
}

/** The reader's choice: kept for the next visit, and shown. */
export function choose(light: Light): void {
  keep("light", light);
  shine(light);
}
