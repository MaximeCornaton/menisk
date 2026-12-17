import { keep, kept } from "./kept.ts";

/** By day, by night, or as the system says. */
export const LIGHTS = ["system", "day", "night"] as const;
export type Light = (typeof LIGHTS)[number];

export function lightNow(): Light {
  return LIGHTS.find((light) => light === kept("light")) ?? "system";
}

/** theme.css holds both values of every colour, and this attribute says which one counts. */
export function shine(light: Light): void {
  keep("light", light);
  document.documentElement.dataset.light = light;
}
