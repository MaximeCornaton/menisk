// Whether a page shows a control before its script ran (script.ts), read in the page and the sheet as published.
import { rulesOf } from "../css.ts";
import { SCRIPT_STATE, type ScriptState } from "../script.ts";

/** What hides an element whatever else lays it out. */
const HIDES = /^display:\s*none\s*!important$/;
const HIDDEN = "data-hidden";

/**
 * How many buttons `html` holds, and how many of them no rule of `css` hides for good, on a page that says `state` of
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
    .on("button", {
      element(button) {
        count.held++;
        if (!button.hasAttribute(HIDDEN)) count.shown++;
      },
    })
    .transform(page);
  return count;
}
