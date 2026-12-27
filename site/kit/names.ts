// What a site gives the kit, in the one place that lists it: the names of its stylesheet that the kit's stylesheets
// read, and what its HTML holds. The build of every site checks both (head.ts).
import { rootOf } from "./css.ts";

/** The names read by base.css: a site defines them in the `:root` of its theme. */
export const BASE_NAMES = [
  "--paper", // the ground of a page
  "--ink", // its text
  "--soft", // its quieter text
  "--line", // its hairlines
  "--accent", // the line under a link
  "--brand", // what the call to act turns to under the pointer
  "--night", // what the line to copy turns to under the pointer
  "--glass", // the ground of a stage
  "--glass-2", // the ground of a selection
  "--water", // the outline of focus
  "--shadow", // under a window
] as const;

/** The names read by home.css. */
export const HOME_NAMES = [
  "--runs", // a row that runs
  "--waits", // a row that waits
  "--command-width", // the line to copy of the hero
] as const;

/** The rule whose names colour the dark window, by day as by night: a site that makes a film gives it (build/film.ts). */
export const DARK_WINDOW = ".terminal.dark";

/** Throws unless `theme`, the text of the site's stylesheet, defines every name for the whole page. */
export function requireNames(theme: string): void {
  if (!theme) throw new Error("the site gives no theme: the text of its stylesheet");
  const defined = rootOf(theme);
  const missing = [...BASE_NAMES, ...HOME_NAMES].filter((name) => !defined.has(name));
  if (missing.length > 0) throw new Error(`the theme does not define ${missing.join(", ")}`);
}

/** The elements every page holds, by id: the header and its menu, and what the footer is made in. */
export const PAGE_IDS = [
  "top",
  "nav",
  "about",
  "footer",
  "lights",
  "languages",
  "footer-links",
] as const;
/** What the home page holds: its first screen, and the foot of it (onward.ts). */
export const HOME_IDS = ["hero", "onward"] as const;
/** What every other page holds: a rail of contents beside its text (docs.css, contents.ts). */
export const DOC_IDS = ["docs", "docs-body", "docs-rail", "docs-text"] as const;

/** A comment whole, or an opening tag: what stands in a comment is read with it, so it is no tag of the page. */
const COMMENT_OR_TAG = /<!--[\s\S]*?-->|<[a-z][^>]*>/g;
const tagsOf = (html: string) =>
  (html.match(COMMENT_OR_TAG) ?? []).filter((one) => !one.startsWith("<!--"));

/** The way to the home page that `data-home` of the body says, on a page that says it. */
export const homeSaidBy = (html: string): string | undefined =>
  bodyOf(html).match(/\sdata-home="([^"]*)"/)?.[1];

const bodyOf = (html: string): string => tagsOf(html).find((tag) => /^<body[\s>]/.test(tag)) ?? "";

/** The attribute however it is written, with a value or none: base.css looks for its name alone. */
const HOME_HELD = /[\s"']data-home(?=[\s=/>])/i;

/**
 * Throws unless the HTML of a page holds what the kit reaches for: the ids, the brand (`a.brand`), and on a page that
 * is not the home page the way to it, `data-home` on the body. The home page holds none: base.css knows it by that.
 */
export function requireHtml(html: string, isHome: boolean): void {
  const tags = tagsOf(html);
  const holds = (mark: RegExp) => tags.some((tag) => mark.test(tag));
  const ids = [...PAGE_IDS, ...(isHome ? HOME_IDS : DOC_IDS)];
  const missing: string[] = ids.filter((id) => !holds(new RegExp(`\\sid="${id}"`)));
  if (!holds(/^<a\s(?:.*\s)?class="(?:[^"]*\s)?brand(?:\s[^"]*)?"/s)) missing.push("a.brand");
  if (!isHome && homeSaidBy(html) === undefined) missing.push("data-home");
  if (missing.length > 0) throw new Error(`the page holds no ${missing.join(", ")}`);
  if (isHome && HOME_HELD.test(bodyOf(html))) throw new Error("the home page holds data-home");
}
