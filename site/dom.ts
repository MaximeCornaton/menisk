import { lessMotion, onLessMotionChange } from "./motion.ts";
/** An element of the page that index.html promises. */
export function find(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`index.html has no #${id}`);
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
 * A link that leaves the site: the one place that makes one. It wears the arrow (page.css, `.external`) and opens in
 * a tab of its own, without giving that tab a hold on this one.
 */
export function outside(name: string, href: string): HTMLElement {
  const link = make("a.external", name);
  link.setAttribute("href", href);
  link.setAttribute("target", "_blank");
  link.setAttribute("rel", "noopener noreferrer");
  return link;
}

/**
 * Buttons of which one is pressed. `then` hears the choice, the first one included. A click goes through `around` (the
 * choice is `apply`, `button` the one pressed), which lets it be made as a change of view; by default it is made at once.
 */
export function offer(
  box: HTMLElement,
  labels: readonly string[],
  chosen: number,
  then: (index: number) => void,
  around: (apply: () => void, button: HTMLElement) => void = (apply) => apply(),
): void {
  const choose = (index: number) => {
    buttons.forEach((button, each) => {
      button.setAttribute("aria-pressed", String(each === index));
    });
    then(index);
  };
  const buttons = labels.map((label, index) => {
    const button = make("button", label);
    button.setAttribute("type", "button");
    button.addEventListener("click", () => around(() => choose(index), button));
    return button;
  });
  box.replaceChildren(...buttons);
  choose(chosen);
}

/** The longest step a frame may take, in milliseconds: a tab that comes back does not play what it missed. */
const LONGEST_FRAME = 50;
/** The time between two frames, within LONGEST_FRAME, and never below 0: the first frame may be stamped before it was
    asked for. */
const stepOf = (last: number, time: number) => Math.min(LONGEST_FRAME, Math.max(0, time - last));

/** Calls `frame` while the element is on the screen and the reader accepts movement, as long as `life` lasts. */
export function whileSeen(
  element: Element,
  frame: (elapsed: number) => void,
  life: AbortSignal,
): void {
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
  const watch = new IntersectionObserver(([entry]) => {
    seenNow = entry?.isIntersecting ?? false;
    last = performance.now();
    ask();
  });
  watch.observe(element);
  life.addEventListener(
    "abort",
    () => {
      watch.disconnect();
      cancelAnimationFrame(asked);
    },
    { once: true },
  );
}

/** Calls `frame` on every frame until it says the motion is over; rejects when `life` ends first. */
export function frames(frame: (elapsed: number) => boolean, life: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let asked = 0;
    let last = performance.now();
    const run = (time: number) => {
      const over = frame(stepOf(last, time));
      last = time;
      if (over) resolve();
      else asked = requestAnimationFrame(run);
    };
    asked = requestAnimationFrame(run);
    life.addEventListener(
      "abort",
      () => {
        cancelAnimationFrame(asked);
        reject(life.reason);
      },
      { once: true },
    );
  });
}

/** Resolves the first time `threshold` of the element is on the screen; rejects when `life` ends first. */
export function seen(element: Element, threshold: number, life: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        watch.disconnect();
        resolve();
      },
      { threshold },
    );
    watch.observe(element);
    life.addEventListener(
      "abort",
      () => {
        watch.disconnect();
        reject(life.reason);
      },
      { once: true },
    );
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

/** Calls `react` at most once per frame while the reader scrolls or the window changes size. */
export function whenScrolled(react: () => void): void {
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
}
