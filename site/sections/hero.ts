import { find, make } from "../dom.ts";
import { playScene } from "../scene/scene.ts";
import { AGENT_NAMES, type Words } from "../text/words.ts";
import { VISITOR } from "../visitor.ts";
import { showCommand } from "./command.ts";

export function showHero(words: Words): void {
  const { title, lead } = words.hero;
  const { machine } = VISITOR;
  const command = make("div.command");
  showCommand(command, words);
  readIn(words.gigabytes);
  const [before = "", agents = "", after = ""] = title(words.machines[machine].name).split("*");
  const [start = "", end = ""] = before.split("#");
  find("promise").replaceChildren(
    make(
      "h1",
      start,
      make("span.amount", words.gigabytes(VISITOR.memory)),
      end,
      make("span.agents-word", agents),
      after,
    ),
    make("p", lead),
    command,
    supports(words),
  );
}

/** What Menisk works with, then where it goes: the agents stand out, the language joins the names. */
function supports(words: Words): HTMLElement {
  const { on, once, systemNames, notYet } = words.hero;
  const list = new Intl.ListFormat(words.language, { type: "conjunction" });
  // A line breaks between names, never inside one, and never inside "on macOS and Linux".
  const whole = (text: string) => text.replaceAll(" ", "\u00a0");
  const agents = list
    .formatToParts(AGENT_NAMES.map(whole))
    .map((part) => (part.type === "element" ? make("b", part.value) : part.value));
  const where = `, ${whole(`${on} ${list.format(systemNames)}.`)}`;
  const today = VISITOR.machine === "windows" ? `${where} ${notYet}` : where;
  return make("p.small", ...agents, today, make("br"), once);
}

/** Who comes from another page of the site, or asked for less movement, finds the glass as it lives. */
const arrives =
  !document.referrer.startsWith(location.origin) &&
  !matchMedia("(prefers-reduced-motion: reduce)").matches;
const readIn = playScene(find("scene"), VISITOR.memory, arrives);
