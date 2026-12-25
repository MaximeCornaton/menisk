// A site that is not Menisk, as much of one as the kit asks: a theme with its names and the shells of its pages.
import { BASE_NAMES, HOME_NAMES } from "../site/kit/names.ts";

/** A theme that defines every name the kit asks, the colour of the page under `--ground`. */
export const THEME = `:root { --hue: 250; --ground: light-dark(#fff, oklch(0.19 0.045 var(--hue)));
  --ink: light-dark(#111, #222); ${[...BASE_NAMES, ...HOME_NAMES]
    .filter((name) => name !== "--ink")
    .map((name) => `${name}: 1px;`)
    .join(" ")} }`;

/** The ids a shell holds: every page's, then those of a home page and those of a page of reading. */
export const PAGE_IDS_HELD = ["top", "nav", "about", "lights", "languages", "footer-links"];
export const DOC_IDS_HELD = ["docs", "docs-body", "docs-rail", "docs-text"];
