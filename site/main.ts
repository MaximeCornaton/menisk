import { settle } from "./language.ts";
import { lightNow, shine } from "./light.ts";
import { showFooter } from "./sections/footer.ts";
import { showHeader } from "./sections/header.ts";
import { showHero } from "./sections/hero.ts";
import { showHood } from "./sections/hood.ts";
import { showHow } from "./sections/how.ts";
import { showInstall } from "./sections/install.ts";
import { showMemory } from "./sections/memory.ts";
import { drawSurface } from "./sections/surface.ts";
import { firstLanguage, type Language, wordsIn } from "./text/words.ts";
import { carryGlass } from "./transition.ts";

function speak(language: Language): void {
  const words = wordsIn(language);
  document.documentElement.lang = language;
  document.title = words.meta.title;
  for (const show of [showHeader, showHero, showHow, showMemory, showHood, showInstall])
    show(words);
  showFooter(words, words.footer, (chosen) => {
    settle(chosen);
    speak(chosen);
  });
}

shine(lightNow());
drawSurface();
carryGlass("scene");
speak(firstLanguage());
