import { find, make } from "../dom.ts";
import type { Words } from "../text/words.ts";
import { showCommand } from "./command.ts";

export function showInstall(words: Words): void {
  const { title, lead, facts, remove } = words.install;
  const command = make("div.command");
  showCommand(command, words);
  const list = facts.map(([fact, more]) => make("li", make("b", fact ?? ""), ` ${more}`));
  list.push(make("li", make("b", remove), " ", make("code", "menisk uninstall")));
  find("install").replaceChildren(
    make(
      "div.page",
      make("div", make("h2", title), make("p.lead", lead)),
      make("div", command, make("ul", ...list)),
    ),
  );
}
