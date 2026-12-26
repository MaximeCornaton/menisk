// Whether a page shows a control before its script ran (script.ts), read in the page and the sheet as published.
import { rulesOf } from "../css.ts";
import { SCRIPT_STATE, type ScriptState } from "../script.ts";

/** What a control is: it answers nobody before the script of its page ran. base.css hides the same ones. */
export const CONTROL = "button, input, select, textarea";

/** What hides an element whatever else lays it out. */
const HIDES = /^display:\s*none\s*!important$/;
const HIDDEN = "data-hidden";

/**
 * How many controls `html` holds, and how many of them no rule of `css` hides for good, on a page that says `state` of
 * its script or, without one, says nothing.
 */
export function controlsOf(
  html: string,
  css: string,
  state?: ScriptState,
): { held: number; shown: number } {
  const page = new HTMLRewriter()
    .on("html", {
      element: (root) => void (state && root.setAttribute(SCRIPT_STATE, state)),
    })
    .transform(html);
  const count = { held: 0, shown: 0 };
  const reader = new HTMLRewriter();
  for (const { within, selector, declarations } of rulesOf(css))
    if (within.length === 0 && declarations.some((one) => HIDES.test(one)))
      reader.on(selector, { element: (one) => void one.setAttribute(HIDDEN, "") });
  reader
    .on(CONTROL, {
      element(control) {
        count.held++;
        if (!control.hasAttribute(HIDDEN)) count.shown++;
      },
    })
    .transform(page);
  return count;
}
