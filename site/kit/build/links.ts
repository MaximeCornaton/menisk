// Where a link of a text of the repository leads: the one reader of what is written between its parentheses, and the one
// way to write another in its place.
import { posix } from "node:path";
import { leaving } from "../dom.ts";

/** A whole address, or a file of the repository and a heading in it (none when empty). */
type Led = { address: string } | { path: string; id: string };

const SCHEME = /^([a-z][a-z\d+.-]*):/i;
/** What a text may lead to outside the repository: never what a browser would run. */
const SCHEMES: readonly string[] = ["https", "mailto"];

export const isWhole = (link: string): boolean => SCHEME.test(link);

/** `link` as it is written in the file `from`. */
export function ledBy(link: string, from: string): Led {
  const scheme = link.match(SCHEME)?.[1];
  if (scheme !== undefined) {
    if (!SCHEMES.includes(scheme))
      throw new Error(`${from} leads to ${link}: ${scheme} is not led to`);
    return { address: link };
  }
  const [target = "", name = ""] = link.split("#");
  return {
    path: target ? posix.join(posix.dirname(from), target) : from,
    id: named(name, link, from),
  };
}

/** The name of a heading as it stands in the page: the parser writes its accents as an address does. */
function named(name: string, link: string, from: string): string {
  try {
    return decodeURIComponent(name);
  } catch (cause) {
    throw new Error(`${from} leads to ${link}, whose anchor cannot be read`, { cause });
  }
}

/** The links of a page, each given to `lead` as it is written: what `lead` sets on it is escaped. */
export const linksLed = (
  html: string,
  lead: (a: HTMLRewriterTypes.Element, link: string) => void,
) =>
  new HTMLRewriter()
    .on("a[href]", { element: (a) => lead(a, a.getAttribute("href") ?? "") })
    .transform(html);

/** Makes a link of a page one that leaves the site, as those that a script draws. */
export function leadOut(a: HTMLRewriterTypes.Element, href: string): void {
  const setAttribute = (name: string, value: string) => void a.setAttribute(name, value);
  leaving({ setAttribute, classList: { add: (name) => setAttribute("class", name) } }, href);
}
