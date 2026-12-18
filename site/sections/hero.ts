import { find, make } from "../dom.ts";
import { playScene } from "../scene/scene.ts";
import type { Words } from "../text/words.ts";
import { VISITOR } from "../visitor.ts";
import { showCommand } from "./command.ts";

export function showHero(words: Words): void {
  const { title, lead, where, notYet } = words.hero;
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
    make("p.small", VISITOR.machine === "windows" ? `${where} ${notYet}` : where),
  );
}

const readIn = playScene(find("scene"), VISITOR.memory);
