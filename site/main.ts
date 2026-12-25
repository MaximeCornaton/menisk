import { showHeader } from "./kit/header.ts";
import { newRendering } from "./kit/lifetime.ts";
import { ran } from "./kit/script.ts";
import { carry } from "./kit/transition.ts";
import { first, onReturn } from "./language.ts";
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
  showHeader(words.nav, words.menu);
  for (const show of [showHero, showHow, showMemory, showHood, showInstall]) show(words, rendering);
  showFooter(words, footerNote(words), speak);
}

shine(lightNow());
drawSurface();
carry("scene", isWritten);
speak(first());
onReturn(speak);
ran();
