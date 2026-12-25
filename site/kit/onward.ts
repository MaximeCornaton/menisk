// The foot of the first screen: it says that the page goes on, and leads there (home.css, `#onward`).
import { find, make } from "./dom.ts";

/** Invites the reader down to the section `id`: its `name`, and a drawing that points to it. */
export function inviteTo(id: string, name: string, drawing: SVGElement): HTMLElement {
  const link = make("a", make("span", name), drawing);
  link.setAttribute("href", `#${id}`);
  const box = find("onward");
  box.replaceChildren(link);
  return box;
}
