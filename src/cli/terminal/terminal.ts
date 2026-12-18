/** Where the output goes, read once by `main.ts`, and the renderer that suits it. */
import type { Doc, Report } from "./blocks.ts";
import { renderPerson } from "./person.ts";
import { renderPipe } from "./pipe.ts";
import { projectNames } from "./values.ts";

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
}

/** A line is never wider than this, however wide the window: prose is read in short lines. */
const WIDEST = 120;
const NARROWEST = 40;
const UNKNOWN = 80;

export interface Terminal {
  /** A person at a terminal: what only they should read (an update to make) is for them. */
  person: boolean;
  json: boolean;
  /** What a command gave, as it is printed. */
  print: (report: Report) => string;
  /** One document, as it is printed. */
  render: (doc: Doc) => string;
}

export function terminalOf(here: Surroundings): Terminal {
  const person = here.tty && !here.json;
  const columns = Math.min(WIDEST, Math.max(NARROWEST, here.columns ?? UNKNOWN));
  const render = (doc: Doc): string => {
    const base = { columns, color: !here.plain, unicode: here.unicode, home: here.home };
    const context = { ...base, project: projectNames(doc) };
    return person ? renderPerson(doc, context) : renderPipe(doc, context);
  };
  return {
    person,
    json: here.json,
    render,
    print: (report) => (here.json ? JSON.stringify(report.json ?? null) : render(report.doc)),
  };
}
