// What the footer of a site is made of: its columns of links (`#footer-links`), and its switches of light
// (`#lights`) and language (`#languages`).
import {
  find,
  make,
  markCurrent,
  markPressed,
  offer,
  outside,
  pageAnswers,
  showChoices,
} from "./dom.ts";
import type { Author } from "./head.ts";
import { onChosenElsewhere } from "./kept.ts";
import type { LanguageChoice } from "./language.ts";
import { choose, LIGHTS, type Light, lightNow, shine } from "./light.ts";
import { change } from "./transition.ts";

/** A link that stays on the site, and one that leaves it (the arrow is drawn by the page). */
export function link(name: string, href: string, leaves = false): HTMLElement {
  if (leaves) return outside(name, href);
  const one = make("a", name);
  one.setAttribute("href", href);
  return one;
}

/** The line under the brand: what the page says of itself, then `madeBy`, in its language, and its author. */
export function showNote(note: string, madeBy: string, author: Author): void {
  const who = outside(author.name, author.url);
  find("footer").replaceChildren(note, make("br"), `${madeBy}\u00a0`, who);
}

/** A column of the footer: what it is about, then its links. */
export function column(title: string, links: HTMLElement[]): HTMLElement {
  const menu = make("nav", make("h3", title), make("ul", ...links.map((one) => make("li", one))));
  menu.setAttribute("aria-label", title);
  return menu;
}

/**
 * The languages of a site, in the order they are offered, each by its own name: links to the page in each, which lead
 * there by themselves on a page whose script did not run. A press is a choice, the one on the language shown too: the
 * site's languages keep it (language.ts), and `speak` draws the page when the language is another one.
 */
export function offerLanguages<Code extends string>(
  { offered, addressIn, settle }: LanguageChoice<Code>,
  names: Record<Code, string>,
  current: Code,
  speak: (code: Code) => void,
): void {
  const choose = (code: Code) => {
    settle(code);
    if (code !== current) speak(code);
  };
  const codes = offered();
  const links = codes.map((code) => {
    const one = link(names[code], addressIn(code));
    one.setAttribute("lang", code);
    markCurrent(one, code === current ? "page" : undefined);
    one.addEventListener("click", (event) => {
      if (!pageAnswers(event)) return;
      event.preventDefault();
      void change("language", () => choose(code), { from: one });
    });
    return one;
  });
  showChoices(find("languages"), links, codes.indexOf(current));
}

/** Day, night or the system, each named in the language of the page. */
export function offerLights(names: Record<Light, string>): void {
  offer(
    find("lights"),
    LIGHTS.map((light) => names[light]),
    LIGHTS.indexOf(lightNow()),
    (index) => choose(LIGHTS[index] ?? "system"),
    (apply, button) => void change("theme", apply, { from: button }),
  );
}

/**
 * The light of a page, said once by its script: the one the reader chose, then each one they choose in another tab, on
 * the page and in its switch if it has one. The language does not follow: a page does not change under who reads it.
 */
export function followLight(): void {
  shine(lightNow());
  onChosenElsewhere("light", () => {
    shine(lightNow());
    markPressed(document.getElementById("lights")?.children ?? [], LIGHTS.indexOf(lightNow()));
  });
}
