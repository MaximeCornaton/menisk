import { find, make, terminal } from "../dom.ts";
import type { Words } from "../text/words.ts";
import { showCommand } from "./command.ts";

/** What the installer prints, word for word. */
const PRINTED = [
  "menisk 0.1.0 (darwin arm64, checksum verified) is in ~/.local/bin",
  "Added the Menisk hook to ~/.claude/settings.json",
  "Try: menisk status",
];

export function showInstall(words: Words): void {
  const { title, lead, facts, remove } = words.install;
  const command = make("div.typed");
  showCommand(command, words);
  const list = facts.map(([fact, more]) => make("li", make("b", fact ?? ""), more ?? ""));
  list.push(make("li", make("b", remove), make("code", "menisk uninstall")));
  find("install").replaceChildren(
    make(
      "div.page",
      make("div.split", make("h2", title), make("p.lead", lead)),
      terminal("zsh", command, ...PRINTED.map((line) => make("p", line))),
      make("ul", ...list),
    ),
  );
}
