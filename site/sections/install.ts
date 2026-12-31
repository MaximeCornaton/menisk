import shown from "program:shown";
import { arrive } from "../kit/arrival.ts";
import { blockAlone } from "../kit/block.ts";
import { comeIn } from "../kit/coming.ts";
import { find, heading, make } from "../kit/dom.ts";
import type { Rendering } from "../kit/lifetime.ts";
import { typedWindow } from "../kit/typed.ts";
import { linkTo } from "../language.ts";
import { DEMO_HOLDS, DEMO_WAITS, INSTALL_LINE } from "../repository.ts";
import { triedSaid } from "../text/limits.ts";
import type { Words } from "../text/words.ts";
import { saidToVisitor } from "../visitor.ts";

/** What each fact comes to, on a cube: one hook more, nothing, nothing, one hook less. */
const COUNTED = [
  ["orange", "+1"],
  ["violet", "0"],
  ["green", "0"],
  ["pink", "-1"],
] as const;

export function showInstall(words: Words, rendering: Rendering): void {
  const { title, lead, onWindows, facts, remove, seeIt } = words.install;
  const said = [
    ...facts.map(([fact = "", more = ""]) => [make("b", fact), more]),
    [make("b", remove), make("code", "menisk uninstall")],
  ];
  const list = said.map((words, index) => {
    const [hue, count] = COUNTED[index] ?? COUNTED[0];
    return make("li", blockAlone(hue, count, 52), ...words);
  });
  const { window, typing } = typedWindow("zsh", [INSTALL_LINE], shown.install, words);
  const { limits } = words.install;
  const measured = make("a", limits.measured);
  measured.setAttribute("href", `${linkTo("usage")}#when-it-helps-and-when-it-does-not`);
  // Words that stand side by side are one text, as the HTML of the built page holds them.
  const [unseen, ...rest] = limits.unseen((typed) => make("code", typed));
  const limited = make(
    "p.limits",
    `${limits.memory} (`,
    measured,
    `). ${triedSaid(words, shown.agents)} ${unseen}`,
    ...rest,
  );
  const waiting = make(
    "p.see-it",
    make("b", seeIt.title),
    ` ${seeIt.first} `,
    make("code", DEMO_HOLDS),
    `, ${seeIt.second} `,
    make("code", DEMO_WAITS),
    `. ${seeIt.outcome}`,
  );
  // For the reader who wants more than the page says.
  const guide = make("a.guide", words.install.guide);
  guide.setAttribute("href", linkTo("usage"));
  const opening = heading(title, saidToVisitor(lead, onWindows));
  const section = find("install");
  section.replaceChildren(
    make("div.page.install", opening, window, limited, make("ul.counted", ...list), waiting, guide),
  );
  // All with the section: what stands at the end of the page may never be higher in the window.
  comeIn(rendering, section, [
    [opening, "below"],
    [window, "left"],
    [limited, "below"],
    ...list.map((fact) => [fact, "right"] as const),
    [waiting, "below"],
    [guide, "below"],
  ]);
  arrive(typing, rendering, true);
}
