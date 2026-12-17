import { make } from "../dom.ts";
import type { Words } from "../text/words.ts";

const INSTALL =
  "curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh";
/** It breaks after a slash, never inside a word. */
const inPieces = () => INSTALL.split(/(?<=[^/]\/)(?!\/)/).flatMap((piece) => [piece, make("wbr")]);
const COPIED_FOR = 1600;

/** The line that installs Menisk, and the button that copies it. */
export function showCommand(box: Element, words: Words): void {
  const line = make("code", ...inPieces());
  const button = make("button", words.copy);
  button.setAttribute("type", "button");
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(INSTALL);
    } catch {
      getSelection()?.selectAllChildren(line);
      return;
    }
    button.textContent = words.copied;
    setTimeout(() => {
      button.textContent = words.copy;
    }, COPIED_FOR);
  });
  // The whole line is the call to act: a click anywhere on it copies it.
  box.addEventListener("click", (event) => {
    if (event.target !== button) button.click();
  });
  box.replaceChildren(line, button);
}
