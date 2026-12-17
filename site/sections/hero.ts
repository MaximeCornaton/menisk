import { find, make } from "../dom.ts";
import { playScene } from "../scene/scene.ts";
import type { Words } from "../text/words.ts";
import { showCommand } from "./command.ts";

export function showHero(words: Words): void {
  const { title, lead, where } = words.hero;
  const command = make("div.command");
  showCommand(command, words);
  readIn(words.gigabytes);
  find("promise").replaceChildren(
    make("h1", title),
    make("p", lead),
    command,
    make("p.small", where),
  );
}

const readIn = playScene(find("scene"));
