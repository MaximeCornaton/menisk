// The foot of the first screen: it says that the page goes on, and leads there (home.css, `#onward`).
import { find, make } from "./dom.ts";
import { draw } from "./svg.ts";

/** Invites the reader down to the section `id`, by its `name` and an arrow. */
export function inviteTo(id: string, name: string): HTMLElement {
  const arrow = draw("svg", { viewBox: "0 0 18 10", width: 18, "aria-hidden": "true" });
  draw("path", { d: "M2 2L9 8L16 2" }, arrow);
  const link = make("a", make("span", name), arrow);
  link.setAttribute("href", `#${id}`);
  const box = find("onward");
  box.replaceChildren(link);
  return box;
}
