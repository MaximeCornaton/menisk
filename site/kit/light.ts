import type { Store } from "./kept.ts";

/** By day, by night, or as the system says. */
export const LIGHTS = ["system", "day", "night"] as const;
export type Light = (typeof LIGHTS)[number];

/** The light of a site, as its reader chose it. */
export interface Lights {
  lightNow(): Light;
  /** The theme holds both values of every colour, and `data-light` says which one counts (scale.css). */
  shine(light: Light): void;
  /** The reader's choice: kept for the next visit, and shown. */
  choose(light: Light): void;
}

export function lightsIn({ kept, keep }: Store): Lights {
  const shine = (light: Light) => {
    document.documentElement.dataset.light = light;
  };
  return {
    lightNow: () => LIGHTS.find((light) => light === kept("light")) ?? "system",
    shine,
    choose: (light) => {
      keep("light", light);
      shine(light);
    },
  };
}
