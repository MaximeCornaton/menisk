import { make } from "./dom.ts";

/** It breaks after a slash, never inside a word. */
const inPieces = (line: string) =>
  line.split(/(?<=[^/]\/)(?!\/)/).flatMap((piece) => [piece, make("wbr")]);
const COPIED_FOR = 1600;

/** What the button says, before and after it copied. */
export interface CopyWords {
  copy: string;
  copied: string;
}

/**
 * The lines a reader types, and the button that copies them, in `box`: base.css lays them out (`.copy-lines`), and the
 * box brings its look (`.command`, `.typed`). Returns what holds the lines.
 */
export function showCommand(box: Element, lines: readonly string[], words: CopyWords): HTMLElement {
  const shown = make("code", ...lines.map((line) => make("span", ...inPieces(line))));
  const button = make("button", words.copy);
  button.setAttribute("type", "button");
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
    } catch {
      getSelection()?.selectAllChildren(shown);
      return;
    }
    button.textContent = words.copied;
    setTimeout(() => {
      button.textContent = words.copy;
    }, COPIED_FOR);
  });
  // The whole box is the call to act: a click anywhere on it copies.
  box.addEventListener("click", (event) => {
    if (event.target !== button) button.click();
  });
  box.classList.add("copy-lines");
  box.replaceChildren(shown, button);
  return shown;
}
