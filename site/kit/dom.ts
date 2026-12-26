import { onEnd } from "./lifetime.ts";
import { lessMotion, onLessMotionChange } from "./motion.ts";
import { hasRan } from "./script.ts";

/**
 * The one change of address inside a page, as a new entry of the history ("push") or in place of the current one
 * ("replace"). The query stays, and the caller says which hash the new address has.
 */
export function moveTo(how: "push" | "replace", path: string, hash: string): void {
  // The icon is read again after a change of address: its relative way is made whole while it still leads there.
  for (const icon of document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'))
    icon.setAttribute("href", icon.href);
  const address = `${path}${location.search}${hash}`;
  if (how === "push") history.pushState(null, "", address);
  else history.replaceState(history.state, "", address);
}

/** An element that the HTML of the page promises. */
export function find(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`the page has no #${id}`);
  return element;
}

/** A new element: its tag and class ("p.small"), then what it holds. */
export function make(name: string, ...content: (Node | string)[]): HTMLElement {
  const [tag = "div", ...classes] = name.split(".");
  const element = document.createElement(tag);
  element.classList.add(...classes);
  element.append(...content);
  return element;
}

/**
 * Whether the page answers a click on a link itself: one with the first button and no key held, on a page whose script
 * ran to its end. Any other is the browser's, which follows the link, opens it in a tab or a window, or saves it: a
 * script that failed half way has drawn links it cannot answer.
 */
export function pageAnswers(
  event: Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">,
): boolean {
  const held = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  return hasRan() && !event.button && !held;
}

/**
 * A link that leaves the site: the one place that makes one. It wears the arrow (base.css, `.external`) and opens in
 * a tab of its own, without giving that tab a hold on this one.
 */
export function outside(name: string, href: string): HTMLElement {
  return leaving(make("a", name), href);
}

/** A link of a text to its own site: it stays in the tab, and `a.own` is drawn as the links of a text are (docs.css). */
export function own(name: string, href: string): HTMLElement {
  const link = make("a.own", name);
  link.setAttribute("href", href);
  return link;
}

/** What makes a link one that leaves the site, whatever made it. */
export function leaving<
  Link extends Pick<Element, "setAttribute"> & { classList: Pick<DOMTokenList, "add"> },
>(link: Link, href: string): Link {
  link.classList.add("external");
  link.setAttribute("href", href);
  link.setAttribute("target", "_blank");
  link.setAttribute("rel", "noopener noreferrer");
  return link;
}

/** Puts `choices` in `box`. They are made again as the page is drawn again: the one chosen takes the focus that was among
    those it held. */
export function showChoices(box: HTMLElement, choices: readonly HTMLElement[], chosen: number) {
  const focused = box.contains(document.activeElement);
  box.replaceChildren(...choices);
  if (focused) choices[chosen]?.focus({ preventScroll: true });
}

/** Says which of these buttons is the one pressed. */
export function markPressed(buttons: Iterable<Element>, chosen: number): void {
  for (const [index, button] of [...buttons].entries())
    button.setAttribute("aria-pressed", String(index === chosen));
}

/**
 * Buttons of which one is pressed, `chosen` at first. `choose` hears a press, and only a press. A click goes through
 * `around` (the press is `apply`, `button` the one pressed), which lets it be made as a change of view; by default it
 * is made at once.
 */
export function offer(
  box: HTMLElement,
  labels: readonly string[],
  chosen: number,
  choose: (index: number) => void,
  around: (apply: () => void, button: HTMLElement) => void = (apply) => apply(),
): void {
  const buttons = labels.map((label, index) => {
    const button = make("button", label);
    button.setAttribute("type", "button");
    const press = () => {
      markPressed(buttons, index);
      choose(index);
    };
    button.addEventListener("click", () => around(press, button));
    return button;
  });
  markPressed(buttons, chosen);
  showChoices(box, buttons, chosen);
}

/** The longest step a frame may take, in milliseconds: a tab that comes back does not play what it missed. */
export const LONGEST_FRAME = 50;
/** The time between two frames, within LONGEST_FRAME, and never below 0: the first frame may be stamped before it was
    asked for. */
const stepOf = (last: number, time: number) => Math.min(LONGEST_FRAME, Math.max(0, time - last));

/**
 * The frames of a drawing: `frame` is called on each one while the drawing is seen and the reader accepts movement, as
 * long as `life` lasts. Returns what tells it whether the drawing is seen. Nothing waits for these frames: a frame loop
 * draws, it never decides when something is over.
 */
export function frameLoop(
  frame: (elapsed: number) => void,
  life: AbortSignal,
): (seenNow: boolean) => void {
  let seenNow = false;
  let asked = 0;
  let last = 0;
  const ask = () => {
    if (!asked && seenNow && !life.aborted && !lessMotion()) asked = requestAnimationFrame(run);
  };
  const run = (time: number) => {
    asked = 0;
    frame(stepOf(last, time));
    last = time;
    ask();
  };
  onLessMotionChange(ask, life);
  onEnd(life, () => cancelAnimationFrame(asked));
  return (now) => {
    seenNow = now;
    last = performance.now();
    ask();
  };
}

/** Calls `frame` on each frame while the element is on the screen and the reader accepts movement, as long as `life`
    lasts. */
export function whileSeen(
  element: Element,
  frame: (elapsed: number) => void,
  life: AbortSignal,
): void {
  const seenNow = frameLoop(frame, life);
  const watch = new IntersectionObserver(([entry]) => seenNow(entry?.isIntersecting ?? false));
  watch.observe(element);
  onEnd(life, () => watch.disconnect());
}

/** Writes `text` in the element when it says something else: the same words again would make the page lay itself out
    again, on every frame that writes them. */
export function writeText(element: Pick<Element, "textContent">, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/** Resolves the first time the element is on the screen as `how` says; rejects when `life` ends first. */
export function seen(
  element: Element,
  life: AbortSignal,
  how: IntersectionObserverInit,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      watch.disconnect();
      resolve();
    }, how);
    watch.observe(element);
    onEnd(life, () => {
      watch.disconnect();
      reject(life.reason);
    });
  });
}

/** A window of a terminal: whose it is, where, then its lines. */
export function terminal(name: string, place: string, ...lines: Node[]): HTMLElement {
  return make("div.terminal", make("div.bar", make("b", name), place), make("div.lines", ...lines));
}

/** What opens a section. */
export function heading(title: string, lead: string, ...more: Node[]): HTMLElement {
  return make("div.heading", make("h2", title), make("p.lead", lead), ...more);
}

/** Where the reader reads: this far down the window. */
export const readingLine = () => innerHeight * 0.4;

/** Says which of several links is where the reader is: `aria-current` with what it is there, or none at all. */
export function markCurrent(link: Element, current: "location" | "page" | undefined): void {
  if (current) link.setAttribute("aria-current", current);
  else link.removeAttribute("aria-current");
}

/** Calls `react` at most once per frame while the reader scrolls or the window changes size, and on the frame after
    whoever calls what it returns. */
export function whenScrolled(react: () => void): () => void {
  let asked = false;
  const ask = () => {
    if (asked) return;
    asked = true;
    requestAnimationFrame(() => {
      asked = false;
      react();
    });
  };
  addEventListener("scroll", ask, { passive: true });
  addEventListener("resize", ask);
  return ask;
}
