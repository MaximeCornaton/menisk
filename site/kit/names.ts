// The names a site defines for base.css, read from the one place that lists them: the comment at its top.
import { rulesOf } from "./css.ts";

/** A line of that list: the name, then what it is for. */
const LISTED = /^\s+(--[a-z0-9-]+)\s+\S/gm;

/** The names `base` (the text of base.css) asks a site to define. */
export const namesAsked = (base: string): string[] =>
  Array.from(base.slice(0, base.indexOf("*/")).matchAll(LISTED), ([, name = ""]) => name);

/** The names of them that `theme` (the text of the site's own stylesheet) does not define for the whole page. */
export function namesMissing(base: string, theme: string): string[] {
  const defined = new Set(
    rulesOf(theme)
      .filter(({ within, selector }) => within.length === 0 && selector === ":root")
      .flatMap(({ declarations }) => declarations.map((one) => one.slice(0, one.indexOf(":")))),
  );
  return namesAsked(base).filter((name) => !defined.has(name));
}
