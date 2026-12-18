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

/** What Menisk works with, as one sentence built from one list, then where it goes: once, for the machine. */
function supports(words: Words): HTMLElement {
  const { worksWith, on, once, systemNames, notYet } = words.hero;
  const list = new Intl.ListFormat(words.language, { type: "conjunction" });
  // A line breaks between names, never inside one, and never inside "on macOS and Linux".
  const whole = (text: string) => text.replaceAll(" ", "\u00a0");
  const agents = list.format(AGENT_NAMES.map(whole));
  const said = `${worksWith} ${agents}, ${whole(`${on} ${list.format(systemNames)}.`)}`;
  const lines = [VISITOR.machine === "windows" ? `${said} ${notYet}` : said, make("br"), once];
  return make("p.small", ...lines);
}

const readIn = playScene(find("scene"), VISITOR.memory);
