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
  return leaving(make("a", name), href);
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

/** Calls `frame` while the element is on the screen and the reader accepts movement. */
export function whileSeen(element: Element, frame: (elapsed: number) => void): void {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let seen = false;
  let asked = 0;
  let last = 0;
  const ask = () => {
    if (!asked && seen && !calm.matches) asked = requestAnimationFrame(run);
  };
  const run = (time: number) => {
    asked = 0;
    // A tab that comes back does not play what it missed.
    frame(Math.min(50, time - last));
    last = time;
    ask();
  };
  calm.addEventListener("change", ask);
  new IntersectionObserver(([entry]) => {
    seen = entry?.isIntersecting ?? false;
    last = performance.now();
    ask();
  }).observe(element);
}

/** A window of a terminal: whose it is, where, then its lines. */
export function terminal(name: string, place: string, ...lines: Node[]): HTMLElement {
  return make("div.terminal", make("div.bar", make("b", name), place), make("div.lines", ...lines));
}

/** What opens a section. */
export function heading(title: string, lead: string, ...more: Node[]): HTMLElement {
  return make("div.heading", make("h2", title), make("p.lead", lead), ...more);
}

/** Adds the class `seen` the first time the element comes on the screen: its animation starts then. */
export function onceSeen(element: Element): void {
  const watch = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return;
      element.classList.add("seen");
      watch.disconnect();
    },
    { threshold: 0.35 },
  );
  watch.observe(element);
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
