// The browser in memory the pages of Menisk's site are drawn in as it is built (kit/build/written.ts), and how each is drawn
// there. It is a tool of the build: nothing of the program or of the pages imports it. Run as a program, it writes the
// one page it is given.
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { writeOne, writtenApart } from "../kit/build/written.ts";
import { SITE_PAGES } from "../pages.ts";
import shown from "./shown.ts";

export const browser = GlobalRegistrator;
export const written = (html: string, url: string) => writtenApart(import.meta.path, html, url);

/** Draws the page the open browser is on as its script does. */
export async function drawPage(): Promise<void> {
  const { page, language } = SITE_PAGES.read(location.pathname);
  const spoken = language ?? SITE_PAGES.plainLanguageOf(page);
  // The module of what the program shows, which the pages import, is made as the bundle of their scripts makes it.
  Bun.plugin(shown);
  if (page === "home") (await import("../home.ts")).speak(spoken);
  // A page is drawn once here: nobody asks it for another language.
  else (await import("../doc.ts")).drawDoc(page, spoken, () => {});
}

if (import.meta.main) await writeOne(browser, drawPage);
