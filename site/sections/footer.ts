import { find, make, offer, outside } from "../dom.ts";
import { LIGHTS, lightNow, shine } from "../light.ts";
import { docsAt, menu } from "../menu.ts";
import { BRANCH, SOURCE } from "../repository.ts";
import { LANGUAGES, type Language, type Words } from "../text/words.ts";
import { change } from "../transition.ts";
import { homeOf } from "./header.ts";

/** A link that stays on the site, and one that leaves it (the arrow is drawn by the page). */
function link(name: string, href: string, leaves = false): HTMLElement {
  if (leaves) return outside(name, href);
  const one = make("a", name);
  one.setAttribute("href", href);
  return one;
}

/** A column of the footer: what it is about, then its links. */
function column(title: string, links: HTMLElement[]): HTMLElement {
  return make("nav", make("h3", title), make("ul", ...links.map((one) => make("li", one))));
}

/** Three kinds of link, each in its own column: the home page, the docs, and what is elsewhere. */
function columns(words: Words): HTMLElement[] {
  const { here, home, docs, project, source, releases, licence, security } = words.links;
  const path = homeOf();
  const pages = Object.entries(words.docs.pages).map(([id, name]) => {
    const one = link(name, docsAt(path, id === "usage" ? "" : `${id}/`));
    // On the docs, a link to a doc turns the page in place.
    one.dataset.doc = id;
    return one;
  });
  const legal = link(words.docs.pages.legal, docsAt(path, "legal/"));
  legal.dataset.doc = "legal";
  return [
    // On the home page these are anchors of the page itself; on a docs page they lead back to it.
    column(
      path ? home : here,
      menu(words, path).map(({ name, href }) => link(name, href)),
    ),
    column(docs, pages),
    column(project, [
      link(source, SOURCE, true),
      link(releases, `${SOURCE}/releases`, true),
      link(licence, `${SOURCE}/blob/${BRANCH}/LICENSE`, true),
      link(security, `${SOURCE}/blob/${BRANCH}/SECURITY.md`, true),
      legal,
    ]),
  ];
}

/** `note` is the line under the brand: what the page says of itself. */
export function showFooter(words: Words, note: string, speak: (language: Language) => void): void {
  const languages = Object.keys(LANGUAGES) as Language[];
  const names = languages.map((language) => LANGUAGES[language]);
  offer(
    find("languages"),
    names,
    languages.indexOf(words.language),
    (index) => {
      const language = languages[index];
      if (language && language !== words.language) speak(language);
    },
    (apply, button) => void change("language", apply, { from: button }),
  );
  const lights = LIGHTS.map((light) => words.lights[light]);
  offer(
    find("lights"),
    lights,
    LIGHTS.indexOf(lightNow()),
    (index) => shine(LIGHTS[index] ?? "system"),
    (apply, button) => void change("theme", apply, { from: button }),
  );
  find("footer-links").replaceChildren(...columns(words));
  find("footer").textContent = note;
}
