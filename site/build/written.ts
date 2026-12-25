// The browser in memory the pages of Menisk's site are drawn in as it is built (kit/written.ts), and how each is drawn
// there. It is a tool of the build: nothing of the program or of the pages imports it.
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { writingIn } from "../kit/written.ts";
import type { Kind } from "../pages.ts";
import type { Language } from "../text/words.ts";

export const browser = GlobalRegistrator;
export const written = writingIn(browser);

/** Draws the page of a kind as its script does, in the browser opened on it. */
export async function drawPage(kind: Kind, language: Language): Promise<void> {
  if (kind === "home") (await import("../home.ts")).speak(language);
  // A page is drawn once here: nobody asks it for another language.
  else (await import("../doc.ts")).drawDoc(kind, language, () => {});
}
