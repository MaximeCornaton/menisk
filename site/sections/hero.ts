import { find, make } from "../dom.ts";
import { playScene } from "../scene/scene.ts";
import type { Words } from "../text/words.ts";
import { machineOfVisitor, memoryOfVisitor } from "../visitor.ts";
import { showCommand } from "./command.ts";

export function showHero(words: Words): void {
  const { title, lead, where, notYet } = words.hero;
  const machine = machineOfVisitor();
  const command = make("div.command");
  showCommand(command, words);
  readIn(words.gigabytes);
  const [before = "", agents = "", after = ""] = title(machine).split("*");
  const [start = "", end = ""] = before.split("#");
  find("promise").replaceChildren(
    make(
      "h1",
      start,
      make("span.amount", words.gigabytes(memory)),
      end,
      make("span.agents-word", agents),
      after,
    ),
    make("p", lead),
    command,
    make("p.small", machine === "windows" ? `${where} ${notYet}` : where),
  );
}

const memory = memoryOfVisitor();
const readIn = playScene(find("scene"), memory);
