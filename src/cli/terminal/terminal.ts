/** Where the output goes, read once by `main.ts`, and the renderer that suits it. */
import { b, type Doc, type Inline, type Report } from "./blocks.ts";
import { renderPerson } from "./person.ts";
import { renderPipe } from "./pipe.ts";
import { cleaned, projectNames } from "./values.ts";

export interface Surroundings {
  /** Standard output is a terminal, and not a pipe or a file. */
  tty: boolean;
  /** Its width, when it says. */
  columns: number | undefined;
  /** NO_COLOR is set, or the terminal is dumb. */
  plain: boolean;
  /** The language of the terminal can draw `…` and `✓`. */
  unicode: boolean;
  /** `--json` was asked. */
  json: boolean;
  home: string;
  /**
   * A screen that can be redrawn: input and output are both terminals that say their size, it is not a dumb one,
   * and `--json` was not asked. It says nothing of who started the command: only `--live` asks for a screen.
   */
  interactive: boolean;
}

/** A line is never wider than this, however wide the window: prose is read in short lines. */
const WIDEST = 120;
const NARROWEST = 40;
const UNKNOWN = 80;

export interface Terminal {
  /** A person at a terminal: what only they should read (an update to make) is for them. */
  person: boolean;
  json: boolean;
  /** The surroundings are those of a screen that can be redrawn (see `Surroundings`). */
  interactive: boolean;
  /** The same surroundings, in a window of another width: what a resize makes. */
  resized: (columns: number | undefined) => Terminal;
  /** What a command gave, as it is printed. */
  print: (report: Report) => string;
  /** One document, as it is printed. */
  render: (doc: Doc) => string;
}

export function terminalOf(here: Surroundings): Terminal {
  const person = here.tty && !here.json;
  const columns = Math.min(WIDEST, Math.max(NARROWEST, here.columns || UNKNOWN));
  const draw = (doc: Doc, forPerson: boolean): string => {
    const safe = cleaned(doc);
    const base = { columns, color: !here.plain, unicode: here.unicode, home: here.home };
    const context = { ...base, project: projectNames(safe) };
    return forPerson ? renderPerson(safe, context) : renderPipe(safe, context);
  };
  return {
    person,
    json: here.json,
    interactive: here.interactive && !here.json,
    resized: (width) => terminalOf({ ...here, columns: width }),
    render: (doc) => draw(doc, person),
    // `--json` is for the commands that have data to give; the others print what they print.
    print: ({ doc, json }) =>
      here.json && json !== undefined ? JSON.stringify(json) : draw(doc, here.tty),
  };
}

/** The surroundings of an agent: what a line that an agent reads (on stderr, or in a hook answer) is drawn for. */
const AGENT: Surroundings = {
  tty: false,
  columns: undefined,
  plain: true,
  unicode: false,
  json: false,
  home: "",
  interactive: false,
};

/** One line for an agent, as the pipe renderer writes it: its units, and no control character. */
export const forAgent = (text: string | Inline): string =>
  terminalOf(AGENT).render([b.note(typeof text === "string" ? [text] : text)]);

/** A line of the program's own, said to an agent: it names itself. */
export const ownLine = (text: string | Inline): string => `menisk: ${forAgent(text)}`;
