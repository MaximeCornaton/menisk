import { find, make, offer } from "../dom.ts";
import { LIGHTS, lightNow, shine } from "../light.ts";
import { docsLink, menu } from "../menu.ts";
import { SOURCE } from "../repository.ts";
import { LANGUAGES, type Language, type Words } from "../text/words.ts";
import { homeOf, linksTo } from "./header.ts";

/** `note` is the line under the links: what the page says of itself. */
export function showFooter(words: Words, note: string, speak: (language: Language) => void): void {
  const source = make("a", "GitHub");
  source.setAttribute("href", SOURCE);
  const languages = Object.keys(LANGUAGES) as Language[];
  const names = languages.map((language) => LANGUAGES[language]);
  offer(find("languages"), names, languages.indexOf(words.language), (index) => {
    const language = languages[index];
    if (language && language !== words.language) speak(language);
  });
  const lights = LIGHTS.map((light) => words.lights[light]);
  offer(find("lights"), lights, LIGHTS.indexOf(lightNow()), (index) =>
    shine(LIGHTS[index] ?? "system"),
  );
  find("footer-links").replaceChildren(
    ...linksTo([...menu(words, homeOf()), docsLink(words, homeOf())]),
    source,
  );
  find("footer").textContent = note;
}
