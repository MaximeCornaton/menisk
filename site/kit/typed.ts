// A window of a terminal that types its line when it is seen, then prints what it prints.
import { animate, onceSeen, type Part, sightOf } from "./arrival.ts";
import { type CopyWords, showCommand } from "./command.ts";
import { make, terminal } from "./dom.ts";
import { timeOf } from "./motion.ts";

/** The lines type themselves, letter by letter; what they print comes after, one line at a time. */
const TYPES: Keyframe[] = [{ clipPath: "var(--types-from)" }, { clipPath: "inset(0)" }];
const PRINTS: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
/** How much of the window is on the screen when the line starts to type itself. */
const TYPES_WHEN_SEEN = { threshold: 0.35 };

export interface Typed {
  /** The window of the shell: the lines with their copy button, then what they print. */
  window: HTMLElement;
  /** Its arrival (arrival.ts). Shown as it ends, it has typed and printed. */
  typing: Part;
}

export function typedWindow(
  shell: string,
  lines: readonly string[],
  printed: readonly string[],
  words: CopyWords,
): Typed {
  const command = make("div.typed");
  const line = showCommand(command, lines, words);
  const answers = printed.map((text) => make("p", text));
  const window = terminal(shell, "", command, ...answers);
  const typing: Part = {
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
        ...answers.map((each, index) =>
          animate(each, PRINTS, { delay: typed + beat * (index + 1), fill: "backwards" }, signal),
        ),
      ];
      return onceSeen(sightOf(window), TYPES_WHEN_SEEN, moving, signal);
    },
    end() {},
  };
  return { window, typing };
}
