import { arrive } from "../kit/arrival.ts";
import { blockAlone } from "../kit/block.ts";
import { comeIn } from "../kit/coming.ts";
import { find, heading, make } from "../kit/dom.ts";
import type { Rendering } from "../kit/lifetime.ts";
import { typedWindow } from "../kit/typed.ts";
import { linkTo } from "../language.ts";
import { INSTALL_LINE } from "../repository.ts";
import type { Words } from "../text/words.ts";

/** The version of the program, put in by site/build.ts from package.json. */
declare const MENISK_VERSION: string;

/** What the installer of this version prints on a Mac with Claude Code. */
const PRINTED = [
  `menisk ${MENISK_VERSION} (darwin arm64, checksum verified) is in ~/.local/bin`,
  "Added the Menisk hook to ~/.claude/settings.json.",
  "Try: ~/.local/bin/menisk status",
];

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
  const { window, typing } = typedWindow("zsh", [INSTALL_LINE], PRINTED, words);
  // For the reader who wants more than the page says.
  const guide = make("a.guide", words.install.guide);
  guide.setAttribute("href", linkTo("usage"));
  const opening = heading(title, lead);
  const section = find("install");
  section.replaceChildren(
    make("div.page.install", opening, window, make("ul.counted", ...list), guide),
  );
  // All with the section: what stands at the end of the page may never be higher in the window.
  comeIn(rendering, section, [
    [opening, "below"],
    [window, "left"],
    ...list.map((fact) => [fact, "right"] as const),
    [guide, "below"],
  ]);
  arrive(typing, rendering, true);
}
