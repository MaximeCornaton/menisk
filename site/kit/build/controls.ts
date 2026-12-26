// What a page shows of what only its script answers (script.ts), read in the page and the sheet as published.
import { rulesOf, selectorsOf } from "../css.ts";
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

/** Marks an element as `mark` says. */
const marks = (mark: string) => ({
  element: (one: HTMLRewriterTypes.Element) => void one.setAttribute(mark, ""),
});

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
    if (within.length === 0 && declarations.some((one) => HIDES.test(one)))
      reader.on(selector, marks(HIDDEN));
    if (declarations.some((one) => SHOWS.test(one))) reader.on(selector, marks(INSISTED));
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
const HOVER = ":hover";
const LIVELY = "data-lively";

/**
 * How many elements of `html` look as if they answered the pointer, by its shape or by a look of their own under it,
 * and are none of what a browser answers by itself nor in one, on a page that says `state` of its script or, without
 * one, says nothing. Only a script answers for them.
 */
export function livelyOf(html: string, css: string, state?: ScriptState): number {
  let lively = 0;
  const reader = new HTMLRewriter();
  for (const one of ANSWERED) reader.on(`${one}, ${one} *`, marks(NATIVE));
  for (const { selector, declarations } of rulesOf(css)) {
    const points = declarations.some((one) => POINTS.test(one));
    for (const one of selectorsOf(selector))
      if (points || one.includes(HOVER)) reader.on(one.replaceAll(HOVER, ""), marks(LIVELY));
  }
  reader
    .on("*", {
      element: (one) => void (one.hasAttribute(LIVELY) && !one.hasAttribute(NATIVE) && lively++),
    })
    .transform(inState(html, state));
  return lively;
}
