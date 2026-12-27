// The film at the top of the README (docs/demo.svg): `bun run site:demo` writes it, and tests/demo.test.ts refuses
// one that is not what would be written now. Menisk's scenario only: the commands, their memory and their durations
// are made up (site/draw/cube.ts, site/simulation.ts), the screen is the program's own (demo-screen.ts, `threadsDoc`,
// the renderer of a terminal), and the film is made by the kit (kit/build/film.ts). No clock, no chance.

import { join } from "node:path";
import { liveLines } from "../../src/cli/status.ts";
import { threadsDoc } from "../../src/cli/status-threads.ts";
import { terminalOf } from "../../src/cli/terminal/terminal.ts";
import { type Frame, filmOf, filmSheet, typedFrames } from "../kit/build/film.ts";
import { namesOf, rootOf } from "../kit/css.ts";
import { USUAL, type Work } from "../simulation.ts";
import { recordedScreen } from "./demo-screen.ts";

/** The file, from the root of the repository: a file of it, not the address of a page. */
export const DEMO = join("docs", "demo.svg");
/** What is said of the film in its window, and what it shows: its label, which is the alt text of the README too. */
const NOTE = "made-up commands, the real screen, sped up";
export const LABEL = `menisk status --live on a 16 GB machine: the commands of four coding agents start while there is memory, one waits and says what it lacks, and starts when another ends (${NOTE}).`;
const ROOT = join(import.meta.dir, "../..");
/** The sheets that name what the window takes, in the order they are read, and the dark window of the site. */
const SIZES = "site/kit/scale.css";
const COLOURS = "site/theme.css";
const DARK_WINDOW = ".terminal.dark";

/** The width of the terminal: from 100 the program sets done, now and next side by side. */
const COLUMNS = 100;
/** Four agents, and the second of theirs at which each asks for its first command. */
const WORK: Work[] = [
  ["shop", ["jest"], 1],
  ["mobile", ["tsc", "vitest"], 6],
  ["docs", ["eslint"], 21],
  ["blog", ["tsc"], 30],
];
/** The story ends here, in seconds of the agents: a command done, some running, one waiting. */
const ENDS_AT = 69;
/** Seconds of the agents between two pictures where nothing happens. */
const TICK = 3;
/** Milliseconds: a key typed, the pause before the command runs, a tick, a moment where something happens, the end. */
const TYPING = { keyMs: 60, enterMs: 500 };
const TICK_MS = 220;
const EVENT_MS = 1200;
const END_MS = 4000;

const terminal = terminalOf({
  tty: true,
  columns: COLUMNS,
  plain: false,
  unicode: true,
  json: false,
  home: "",
  interactive: false,
});

/** The screen from its first reading to the end of the story. */
function screenFrames(): Frame[] {
  const screen = recordedScreen(USUAL, WORK);
  const frames: Frame[] = [];
  let told = "";
  for (let second = 0; second <= ENDS_AT; second++) {
    if (second > 0) screen.advance();
    const { moment, data } = screen.read();
    const happens = moment !== told;
    told = moment;
    if (!happens && second % TICK !== 0 && second !== ENDS_AT) continue;
    const ms = second === ENDS_AT ? END_MS : happens ? EVENT_MS : TICK_MS;
    const picture = terminal.render(threadsDoc(data)).split("\n");
    frames.push({ text: liveLines(terminal, picture).join("\n"), ms });
  }
  return frames;
}

/** The names of the dark window of the site: the sizes and hues of every page, then the theme, then that window. */
async function windowTheme(): Promise<Map<string, string>> {
  const [sizes, colours] = await Promise.all(
    [SIZES, COLOURS].map((file) => Bun.file(join(ROOT, file)).text()),
  );
  return new Map([...rootOf(`${sizes}\n${colours}`), ...namesOf(colours ?? "", DARK_WINDOW)]);
}

export async function demoFilm(): Promise<string> {
  return filmOf(
    {
      columns: COLUMNS,
      frames: [...typedFrames("$ ", "menisk status --live", TYPING), ...screenFrames()],
      title: "Menisk",
      note: NOTE,
      label: LABEL,
      theme: await windowTheme(),
    },
    await filmSheet(),
  );
}

if (import.meta.main) await Bun.write(join(ROOT, DEMO), await demoFilm());
