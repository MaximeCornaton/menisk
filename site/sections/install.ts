import { blockAlone } from "../draw/cube.ts";
import { animate, arrive, onceSeen, type Part, sightOf } from "../kit/arrival.ts";
import { find, heading, make, terminal } from "../kit/dom.ts";
import type { Rendering } from "../kit/lifetime.ts";
import { timeOf } from "../kit/motion.ts";
import { pageAt } from "../pages.ts";
import type { Words } from "../text/words.ts";
import { showCommand } from "./command.ts";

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

/** The line types itself, letter by letter; what it prints comes after it, one line at a time. */
const TYPES: Keyframe[] = [{ clipPath: "var(--types-from)" }, { clipPath: "inset(0)" }];
const PRINTS: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
/** How much of the window is on the screen when the line starts to type itself. */
const TYPES_WHEN_SEEN = { threshold: 0.35 };

export function showInstall(words: Words, rendering: Rendering): void {
  const { title, lead, facts, remove } = words.install;
  const command = make("div.typed");
  const line = showCommand(command, words);
  const said = [
    ...facts.map(([fact = "", more = ""]) => [make("b", fact), more]),
    [make("b", remove), make("code", "menisk uninstall")],
  ];
  const list = said.map((words, index) => {
    const [hue, count] = COUNTED[index] ?? COUNTED[0];
    return make("li", blockAlone(hue, count, 52), ...words);
  });
  const printed = PRINTED.map((text) => make("p", text));
  const window = terminal("zsh", "", command, ...printed);
  // For the reader who wants more than the page says.
  const guide = make("a.guide", words.install.guide);
  guide.setAttribute("href", pageAt("", "usage"));
  find("install").replaceChildren(
    make("div.page", heading(title, lead), window, make("ul", ...list), guide),
  );
  arrive(typing(window, line, printed), rendering, true);
}

/** The window types its line when it is seen, then prints what the installer prints. Shown as it ends, it has. */
function typing(window: HTMLElement, line: HTMLElement, printed: HTMLElement[]): Part {
  return {
    play(signal) {
      const typed = timeOf("--type-time");
      const beat = timeOf("--print-beat");
      const moving = [
        animate(
          line,
          TYPES,
          { duration: typed, easing: `steps(${line.textContent.length})`, fill: "backwards" },
          signal,
        ),
        ...printed.map((each, index) =>
          animate(each, PRINTS, { delay: typed + beat * (index + 1), fill: "backwards" }, signal),
        ),
      ];
      return onceSeen(sightOf(window), TYPES_WHEN_SEEN, moving, signal);
    },
    end() {},
  };
}
