// The home page in one language: what is drawn again when the language changes, and what the build writes into its HTML.
import { showHeader } from "./kit/header.ts";
import { newRendering } from "./kit/lifetime.ts";
import { showFooter } from "./sections/footer.ts";
import { showHero } from "./sections/hero.ts";
import { showHood } from "./sections/hood.ts";
import { showHow } from "./sections/how.ts";
import { showInstall } from "./sections/install.ts";
import { showMemory } from "./sections/memory.ts";
import { footerNote } from "./text/measures.ts";
import { type Language, wordsIn } from "./text/words.ts";

export function speak(language: Language): void {
  const rendering = newRendering();
  const words = wordsIn(language);
  document.documentElement.lang = language;
  document.title = words.meta.title;
  showHeader(words.nav, words.menu);
  for (const show of [showHero, showHow, showMemory, showHood, showInstall]) show(words, rendering);
  showFooter(words, footerNote(words), speak);
}
