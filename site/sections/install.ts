import { arrive } from "../kit/arrival.ts";
import { blockAlone } from "../kit/block.ts";
import { find, heading, make } from "../kit/dom.ts";
import type { Rendering } from "../kit/lifetime.ts";
import { typedWindow } from "../kit/typed.ts";
import { pageAt } from "../pages.ts";
import { INSTALL_LINE } from "../repository.ts";
import { shown } from "../shown.ts";
import type { Words } from "../text/words.ts";

/** What each fact comes to, on a cube: one line more, nothing, nothing, one line less. */
const COUNTED = [
  ["orange", "+1"],
  ["violet", "0"],
  ["green", "0"],
  ["pink", "-1"],
] as const;

export function showInstall(words: Words, rendering: Rendering): void {
  const { title, lead, facts, remove } = words.install;
  const said = [
    ...facts.map(([fact = "", more = ""]) => [make("b", fact), more]),
    [make("b", remove), make("code", "menisk uninstall")],
  ];
  const list = said.map((words, index) => {
    const [hue, count] = COUNTED[index] ?? COUNTED[0];
    return make("li", blockAlone(hue, count, 52), ...words);
  });
  const { window, typing } = typedWindow("zsh", [INSTALL_LINE], shown().install, words);
  // For the reader who wants more than the page says.
  const guide = make("a.guide", words.install.guide);
  guide.setAttribute("href", pageAt("", "usage"));
  find("install").replaceChildren(
    make("div.page.install", heading(title, lead), window, make("ul.counted", ...list), guide),
  );
  arrive(typing, rendering, true);
}
