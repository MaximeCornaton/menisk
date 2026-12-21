import { lessMotion } from "./motion.ts";
import { pageOf } from "./pages.ts";

/**
 * Every change of view of the site goes through this file, and nowhere else calls `startViewTransition`. A change has a
 * kind, and the kind says how it moves (the motion is in page.css, under `html[data-change="..."]`, with the durations and
 * the easing of theme.css):
 *   page      one page of the site for another (the browser does it, `carryGlass` tells it what is the same on both)
 *   doc       one doc for the other, on the docs page: the band stays, the body slides the way the reader goes
 *   theme     day, night or the system: the new light grows from the switch that was pressed
 *   language  the same page in the other language: made at once, with no motion (a dip or two texts at once would show)
 * The header and the switches are not part of the moving: each is its own element for the browser. When the browser
 * cannot, or the reader asks for calm, the change is made at once. The one home of "calm" for changes of view is the
 * `::view-transition` rule of page.css; the check below is its side in code: for a change made here, it decides whether
 * there is a transition at all, which CSS cannot.
 */
export type Kind = "page" | "doc" | "theme" | "language";

interface Options {
  /** For a doc: the way the reader goes. */
  direction?: "forward" | "back";
  /** For a theme: what was pressed, where the new light starts. */
  from?: Element;
}

/** The kinds that are made at once, whatever the browser can do: the scroll still follows what was pressed. */
export const INSTANT: readonly Kind[] = ["language"];
let current = 0;

/** Makes `update` happen as a change of `kind`. Resolves when it has been made and its motion is over. */
export async function change(kind: Kind, update: () => void, options: Options = {}): Promise<void> {
  const root = document.documentElement;
  if (!document.startViewTransition || lessMotion() || INSTANT.includes(kind)) {
    inPlace(update, options.from)();
    return;
  }
  const mine = ++current;
  root.dataset.change = kind;
  if (options.direction) root.dataset.direction = options.direction;
  if (options.from) reveal(root, options.from);
  try {
    await document.startViewTransition(inPlace(update, options.from)).finished;
  } finally {
    // A change made while this one was moving has taken its place: it clears its own marks.
    if (mine === current) {
      delete root.dataset.change;
      delete root.dataset.direction;
    }
  }
}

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

/** What a browser tells a page that another is about to replace it (Chrome: `pageswap`). */
interface Swap extends Event {
  viewTransition?: { types: Set<string> } | null;
  activation?: { entry: { url: string } } | null;
}

/**
 * The glass is one element in two pages: the one of the home page and the one of the docs. The browser may morph one into
 * the other, but only when it is on the screen: from nowhere it would fly in.
 */
export function carryGlass(id: string): void {
  addEventListener("pageswap", (event) => {
    const { viewTransition, activation } = event as Swap;
    const glass = document.getElementById(id);
    if (glass) {
      const box = glass.getBoundingClientRect();
      // Off the screen it is not carried. Only "none" is written on the element, the name every rule of page.css gives
      // it when it is not carried: a page the browser keeps and brings back keeps it, and a change of light still finds
      // the glass in its light. On the screen the name is the one of page.css.
      glass.style.setProperty(
        "view-transition-name",
        box.bottom > 0 && box.top < innerHeight ? "" : "none",
      );
    }
    // To a page of text the new page comes from the right, back to the home page from the left.
    const going = activation ? !!pageOf(new URL(activation.entry.url).pathname) : true;
    viewTransition?.types.add(going ? "forward" : "back");
  });
}
