import { find } from "./dom.ts";
import { showExample } from "./sections/example.ts";
import { showHeader } from "./sections/header.ts";
import { showHero } from "./sections/hero.ts";
import { showHow } from "./sections/how.ts";
import { showInstall } from "./sections/install.ts";
import { showMac } from "./sections/mac.ts";
import { drawSurface } from "./sections/surface.ts";
import { firstLanguage, keepLanguage, type Language, wordsIn } from "./text/words.ts";

function speak(language: Language): void {
  const words = wordsIn(language);
  document.documentElement.lang = language;
  showHeader(words, (other) => {
    keepLanguage(other);
    speak(other);
  });
  for (const show of [showHero, showHow, showExample, showMac, showInstall]) show(words);
  find("footer").textContent = words.footer;
}

drawSurface();
speak(firstLanguage());
