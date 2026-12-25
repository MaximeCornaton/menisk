// The browser in memory the pages of Menisk's site are drawn in as it is built (kit/build/written.ts). It is a tool of
// the build: nothing of the program or of the pages imports it. Run as a program, it writes the one page it is given.
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { type Unwritten, writeOne, writtenApart } from "../kit/build/written.ts";
import shown from "./shown.ts";

export const written = (page: Unwritten) => writtenApart(import.meta.path, page);

if (import.meta.main) {
  // The module of what the program shows, which the pages import, is made as the bundle of their scripts makes it.
  Bun.plugin(shown);
  await writeOne(GlobalRegistrator);
}
