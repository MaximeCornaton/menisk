import { find, make } from "../dom.ts";
import { LANGUAGES, type Language, type Words } from "../text/words.ts";
import { linksTo } from "./header.ts";

const SOURCE = "https://github.com/MaximeCornaton/menisk";

export function showFooter(words: Words, speak: (language: Language) => void): void {
  const source = make("a", "GitHub");
  source.setAttribute("href", SOURCE);
  const languages = Object.entries(LANGUAGES).map(([language, name]) => {
    const button = make("button", name);
    button.lang = language;
    button.setAttribute("type", "button");
    button.setAttribute("aria-pressed", String(language === words.language));
    button.addEventListener("click", () => speak(language as Language));
    return button;
  });
  find("footer-links").replaceChildren(...linksTo(words.nav), source);
  find("languages").replaceChildren(...languages);
  find("footer").textContent = words.footer;
}
