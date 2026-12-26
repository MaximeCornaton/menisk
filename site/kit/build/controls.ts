// What a page shows of what only its script answers (script.ts), read in the page and the sheet as published.
import { answersPointer, elementOf, HOVER, isPart, rulesOf, selectorsOf } from "../css.ts";
import { SCRIPT_STATE, type ScriptState } from "../script.ts";

/**
 * How many elements of `html` a reader could take for working before the script of the page ran: controls on the screen,
 * and what looks alive under the pointer. `buildSite` publishes no page that has one.
 */
export const deadIn = (html: string, css: string): number =>
  controlsOf(html, css).shown + livelyOf(html, css);

/** What a control is: it answers nobody before the script of its page ran. base.css hides the same ones. */
export const CONTROL = "button, input, select, textarea";

/** What hides an element whatever else lays it out, but for a rule that insists as much (SHOWS). */
const HIDES = /^display:\s*none\s*!important$/;
const HIDDEN = "data-hidden";
/** What may win over it: which of two such rules is the stronger is not read, so either is enough to show. */
const SHOWS = /^display:(?!\s*none\b).*!important$/;
const INSISTED = "data-insisted";

/** `html` on a page that says `state` of its script or, without one, says nothing. */
const inState = (html: string, state: ScriptState | undefined) =>
  new HTMLRewriter()
    .on("html", {
      element: (root) => void (state && root.setAttribute(SCRIPT_STATE, state)),
    })
    .transform(html);

/** Has `reader` write `mark` on every element of `selector`, made from `written`, which a sheet says. The reader knows
    fewer selectors than a browser. */
function marks(reader: HTMLRewriter, mark: string, selector: string, written = selector): void {
  try {
    reader.on(selector, { element: (one) => void one.setAttribute(mark, "") });
  } catch (cause) {
    throw new Error(`the build cannot tell which elements "${written}" is about`, { cause });
  }
}

/**
 * How many controls `html` holds, and how many of them no rule of `css` hides for good, on a page that says `state` of
 * its script or, without one, says nothing.
 */
export function controlsOf(
  html: string,
  css: string,
  state?: ScriptState,
): { held: number; shown: number } {
  const count = { held: 0, shown: 0 };
  const reader = new HTMLRewriter();
  for (const { within, selector, declarations } of rulesOf(css)) {
    const hides = within.length === 0 && declarations.some((one) => HIDES.test(one));
    const shows = declarations.some((one) => SHOWS.test(one));
    // A part of an element comes and goes without it.
    for (const one of selectorsOf(selector).filter((each) => !isPart(each))) {
      if (hides) marks(reader, HIDDEN, one);
      if (shows) marks(reader, INSISTED, one);
    }
  }
  reader
    .on(CONTROL, {
      element(control) {
        count.held++;
        if (!control.hasAttribute(HIDDEN) || control.hasAttribute(INSISTED)) count.shown++;
      },
    })
    .transform(inState(html, state));
  return count;
}

/** What a browser answers by itself, or base.css hides until the script ran. */
const ANSWERED = ["a[href]", "summary", "label", ...selectorsOf(CONTROL)];
const NATIVE = "data-native";
/** What says to the pointer that a click does something. */
const POINTS = /^cursor:\s*pointer\b/;
const LIVELY = "data-lively";

/** An element with what stands before it under the same parent, which the reader cannot ask for. */
const BESIDE = /(?:\([^)]*\)|\[[^\]]*\]|[^\s>+~([])+\s*[+~]\s*/g;
/** `:hover` alone, which is of any element. */
const ANY = new RegExp(`(?<=^|[\\s>])${HOVER}(?=$|[\\s>])`, "g");
/** The selector of what `selector` is about, whether the pointer is there or not. One that must follow another is asked
    for wherever it stands: a look is then found in too many places, never in too few. */
const atRest = (selector: string): string =>
  elementOf(selector).replace(BESIDE, "").replace(ANY, "*").replaceAll(HOVER, "");

/**
 * How many elements of `html` look as if they answered the pointer, by its shape or by a look of their own under it,
 * and are none of what a browser answers by itself nor in one, on a page that says `state` of its script or, without
 * one, says nothing. Only a script answers for them.
 */
export function livelyOf(html: string, css: string, state?: ScriptState): number {
  let lively = 0;
  const reader = new HTMLRewriter();
  for (const one of ANSWERED) marks(reader, NATIVE, `${one}, ${one} *`);
  for (const { selector, declarations } of rulesOf(css)) {
    const points = declarations.some((one) => POINTS.test(one));
    for (const one of selectorsOf(selector))
      if (points || answersPointer(one)) marks(reader, LIVELY, atRest(one), one);
  }
  reader
    .on("*", {
      element: (one) => void (one.hasAttribute(LIVELY) && !one.hasAttribute(NATIVE) && lively++),
    })
    .transform(inState(html, state));
  return lively;
}
