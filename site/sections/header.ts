import { find, make } from "../dom.ts";
import type { Language, Words } from "../text/words.ts";

/** One link for every section of the page: a section without a name here does not exist. */
export function showHeader(words: Words, speak: (language: Language) => void): void {
  const links = Object.entries(words.nav).map(([id, name]) => {
    const link = make("a", name);
    link.setAttribute("href", `#${id}`);
    return link;
  });
  find("nav").replaceChildren(...links);

  const button = find("language");
  button.title = words.otherLanguage;
  button.setAttribute("aria-label", words.otherLanguage);
  button.onclick = () => speak(words.language === "en" ? "fr" : "en");
}

addEventListener("scroll", () => find("top").classList.toggle("moved", scrollY > 20), {
  passive: true,
});
