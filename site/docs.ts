import { keep } from "./kept.ts";
import { lightNow, shine } from "./light.ts";
import { showContents } from "./sections/contents.ts";
import { drawCrest } from "./sections/crest.ts";
import { showFooter } from "./sections/footer.ts";
import { showHeader } from "./sections/header.ts";
import { firstLanguage, type Language, wordsIn } from "./text/words.ts";

function speak(language: Language): void {
  const words = wordsIn(language);
  document.documentElement.lang = language;
  for (const show of [showHeader, showContents]) show(words);
  showFooter(words, words.docs.note, (chosen) => {
    keep("language", chosen);
    speak(chosen);
  });
}

shine(lightNow());
drawCrest();
speak(firstLanguage());
