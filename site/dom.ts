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
