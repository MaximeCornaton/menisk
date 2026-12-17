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
  // The amount in the title is a glass too: it fills with the one beside it.
  const amount = make("span.amount", words.gigabytes(memory));
  const [before = "", after = ""] = title(machine, "|").split("|");
  readIn((taken) => {
    amount.style.setProperty("--filled", (taken / memory).toFixed(3));
    return words.gigabytes(taken);
  });
  find("promise").replaceChildren(
    make("h1", before, amount, after),
    make("p", ...stressed(lead)),
    command,
    make("p.small", machine === "windows" ? `${where} ${notYet}` : where),
  );
}

/** Words between stars are the ones to remember. */
const stressed = (text: string) =>
  text.split("*").map((part, index) => (index % 2 ? make("b", part) : part));

const memory = memoryOfVisitor();
const readIn = playScene(find("scene"), memory);
