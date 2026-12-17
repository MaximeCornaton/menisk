import { showFooter } from "./sections/footer.ts";
import { showHeader } from "./sections/header.ts";
import { showHero } from "./sections/hero.ts";
import { showHood } from "./sections/hood.ts";
import { showHow } from "./sections/how.ts";
import { showInstall } from "./sections/install.ts";
import { showMemory } from "./sections/memory.ts";
import { drawSurface } from "./sections/surface.ts";
import { firstLanguage, keepLanguage, type Language, wordsIn } from "./text/words.ts";

function speak(language: Language): void {
  const words = wordsIn(language);
  document.documentElement.lang = language;
  for (const show of [showHeader, showHero, showHow, showMemory, showHood, showInstall])
    show(words);
  showFooter(words, (chosen) => {
    keepLanguage(chosen);
    speak(chosen);
  });
}

drawSurface();
speak(firstLanguage());
