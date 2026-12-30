// A site that is not Menisk, as much of one as the kit asks: a theme with its names and the shells of its pages.
import { BASE_NAMES, HOME_NAMES } from "../site/kit/names.ts";

/** A theme that defines every name the kit asks, the colour of the page under `--ground`. */
export const THEME = `:root { --hue: 250; --ground: light-dark(#fff, oklch(0.19 0.045 var(--hue)));
  --ink: light-dark(#111, #222); ${[...BASE_NAMES, ...HOME_NAMES]
    .filter((name) => name !== "--ink")
    .map((name) => `${name}: 1px;`)
    .join(" ")} }`;

/** Who made it. */
export const AUTHOR = { name: "A", url: "https://example.org/a/" };

/** The software it is that of. */
export const SOFTWARE = {
  operatingSystem: "Linux",
  license: "https://example.org/licence",
  source: "https://example.org/a/x",
};
