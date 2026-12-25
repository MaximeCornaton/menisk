import { arrive, comingIn, sectionOf } from "./kit/arrival.ts";
import { find } from "./kit/dom.ts";
import { showHeader } from "./kit/header.ts";
import { newRendering } from "./kit/lifetime.ts";
import { carry } from "./kit/transition.ts";
import { first, settle } from "./language.ts";
import { lightNow, shine } from "./light.ts";
import { isWritten } from "./pages.ts";
import { showFooter } from "./sections/footer.ts";
import { showHero } from "./sections/hero.ts";
import { showHood } from "./sections/hood.ts";
import { showHow } from "./sections/how.ts";
import { showInstall } from "./sections/install.ts";
import { showMemory } from "./sections/memory.ts";
import { drawSurface } from "./sections/surface.ts";
import { footerNote } from "./text/measures.ts";
import { type Language, wordsIn } from "./text/words.ts";

function speak(language: Language): void {
  const rendering = newRendering();
  const words = wordsIn(language);
  document.documentElement.lang = language;
  document.title = words.meta.title;
  showHeader(words.nav);
  for (const show of [showHero, showHow, showMemory, showHood, showInstall]) show(words, rendering);
  for (const id of ["how", "memory", "hood", "install"])
    arrive(comingIn(sectionOf(find(id))), rendering, true);
  showFooter(words, footerNote(words), (chosen) => {
    settle(chosen);
    speak(chosen);
  });
}

shine(lightNow());
drawSurface();
carry("scene", isWritten);
speak(first());
// Going back or forward may bring an address in another language than the one the page is written in.
addEventListener("popstate", () => {
  const spoken = first();
  if (spoken !== document.documentElement.lang) speak(spoken);
});
