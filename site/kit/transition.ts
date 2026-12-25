import { reportUnlessStopped } from "./lifetime.ts";
import { lessMotion } from "./motion.ts";

/**
 * Every change of view of the site goes through this file, and nowhere else calls `startViewTransition`. A change has a
 * kind, and the kind says how it moves (the motion is in base.css and the site's CSS, under
 * `html[data-change="..."]`, with the durations and the easing of scale.css):
 *   page      one page of the site for another (the browser does it, `carry` tells it what is the same on both)
 *   theme     day, night or the system: the new light grows from the switch that was pressed
 *   language  the same page in the other language: made at once, with no motion (a dip or two texts at once would show)
 * The header and the switches are not part of the moving: each is its own element for the browser. When the browser
 * cannot, or the reader asks for calm, the change is made at once. The one home of "calm" for changes of view is the
 * `::view-transition` rule of base.css; the check below is its side in code: for a change made here, it decides whether
 * there is a transition at all, which CSS cannot.
 */
export type Kind = "page" | "theme" | "language";

interface Options {
  /** The way the reader goes, for a change that has one. */
  direction?: "forward" | "back";
  /** For a theme: what was pressed, where the new light starts. */
  from?: Element;
}

/** The kinds that are made at once, whatever the browser can do: the scroll still follows what was pressed. */
export const INSTANT: readonly Kind[] = ["language"];
let current = 0;

/** Makes `update` happen as a change of `kind`. Resolves when it has been made and its motion is over. */
async function changeAs(kind: string, update: () => void, options: Options): Promise<void> {
  const root = document.documentElement;
  if (!document.startViewTransition || lessMotion() || INSTANT.some((one) => one === kind)) {
    inPlace(update, options.from)();
    return;
  }
  const mine = ++current;
  root.dataset.change = kind;
  if (options.direction) root.dataset.direction = options.direction;
  if (options.from) reveal(root, options.from);
  try {
    const transition = document.startViewTransition(inPlace(update, options.from));
    // A change made while this one is coming takes its place, and its motion is refused: that is how it was meant.
    transition.ready.catch(reportUnlessStopped);
    await transition.finished;
  } finally {
    // A change made while this one was moving has taken its place: it clears its own marks.
    if (mine === current) {
      delete root.dataset.change;
      delete root.dataset.direction;
    }
  }
}

/** The changes of view of a site: the kit's kinds, and those the site adds (`Own`), which its CSS moves. */
export const changer =
  <Own extends string = never>() =>
  (kind: Kind | Own, update: () => void, options: Options = {}) =>
    changeAs(kind, update, options);
export const change = changer();

/**
 * What was pressed stays where it was on the screen: when the change makes the page longer or shorter above it, the
 * scroll follows, so the reader's finger is still on the switch.
 */
function inPlace(update: () => void, pressed?: Element): () => void {
  const box = pressed?.parentElement;
  const id = box?.id;
  const was = box?.getBoundingClientRect().top;
  return () => {
    update();
    const now = id ? document.getElementById(id)?.getBoundingClientRect().top : undefined;
    if (now !== undefined && was !== undefined && now !== was)
      scrollBy({ top: now - was, behavior: "instant" });
  };
}

/** The new light is a circle that grows from the middle of `from` until it covers the farthest corner of the screen. */
function reveal(root: HTMLElement, from: Element): void {
  const box = from.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  root.style.setProperty("--reveal-x", `${x}px`);
  root.style.setProperty("--reveal-y", `${y}px`);
  root.style.setProperty(
    "--reveal-radius",
    `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`,
  );
}

/**
 * The element of `id` is one in two pages. The browser may morph one into the other, but only when it is on the screen:
 * from nowhere it would fly in. `forward` says whether a path is a step forward from where the reader is.
 */
export function carry(id: string, forward: (path: string) => boolean): void {
  window.addEventListener("pageswap", ({ viewTransition, activation }) => {
    const carried = document.getElementById(id);
    if (carried) {
      const box = carried.getBoundingClientRect();
      // Off the screen it is not carried. Only "none" is written on the element, the name every rule of the page gives
      // it when it is not carried: a page the browser keeps and brings back keeps it, and a change of light still finds
      // the element in its light. On the screen the name is the one of the page's CSS.
      carried.style.setProperty(
        "view-transition-name",
        box.bottom > 0 && box.top < innerHeight ? "" : "none",
      );
    }
    // Forward, the new page comes from the right, back from the left.
    // An address the browser does not give (no activation, or an entry without one) counts as going forward.
    const to = activation?.entry.url;
    const going = to ? forward(new URL(to).pathname) : true;
    viewTransition?.types.add(going ? "forward" : "back");
  });
}
