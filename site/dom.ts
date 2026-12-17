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

/** Buttons of which one is pressed. Returns nothing: `then` hears the choice, the first one included. */
export function offer(
  box: HTMLElement,
  labels: readonly string[],
  chosen: number,
  then: (index: number) => void,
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
    button.addEventListener("click", () => choose(index));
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

/** A window of a terminal: its name, then its lines. */
export function terminal(name: string, ...lines: Node[]): HTMLElement {
  return make("div.terminal", make("div.bar", name), make("div.lines", ...lines));
}
