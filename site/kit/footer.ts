// What the footer of a site is made of: its columns of links (`#footer-links`), and its switches of light
// (`#lights`) and language (`#languages`).
import { find, make, offer, outside } from "./dom.ts";
import type { Author } from "./head.ts";
import type { LanguageChoice } from "./language.ts";
import { LIGHTS, type Light, type Lights } from "./light.ts";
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
 * The languages of a site, in the order they are offered, each by its own name. A press is a choice, the one on the
 * language shown too: the site's languages keep it (language.ts), and `speak` draws the page when the language is
 * another one.
 */
export function offerLanguages<Code extends string>(
  { offered, settle }: LanguageChoice<Code>,
  names: Record<Code, string>,
  current: Code,
  speak: (code: Code) => void,
): void {
  const codes = offered();
  offer(
    find("languages"),
    codes.map((code) => names[code]),
    codes.indexOf(current),
    (index) => {
      const code = codes[index];
      if (!code) return;
      settle(code);
      if (code !== current) speak(code);
    },
    (apply, button) => void change("language", apply, { from: button }),
  );
}

/** Day, night or the system, each named in the language of the page. */
export function offerLights(lights: Lights, names: Record<Light, string>): void {
  offer(
    find("lights"),
    LIGHTS.map((light) => names[light]),
    LIGHTS.indexOf(lights.lightNow()),
    (index) => lights.choose(LIGHTS[index] ?? "system"),
    (apply, button) => void change("theme", apply, { from: button }),
  );
}
