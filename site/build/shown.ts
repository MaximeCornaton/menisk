import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_CODE } from "../../src/adapters/agents/claude.ts";
import { installDoc } from "../../src/cli/install.ts";
import { COLUMNS } from "../../src/cli/status.ts";
import { terminalOf } from "../../src/cli/terminal/terminal.ts";
import { programVersion } from "../../src/cli/version.ts";
import type { Shown } from "../shown.ts";

/** The line of install.sh that says what it placed. */
const PLACED = /^ *echo "(\$version .*)"$/m;
/** The person of the sample, so that the page shows nothing of the machine that built it. */
const HOME = "/Users/you";
/** The width of the sample: the narrowest at which the link of an agent's permission rules is not cut. */
const COLUMNS_SHOWN = 104;

const terminal = terminalOf({
  tty: true,
  columns: COLUMNS_SHOWN,
  plain: true,
  unicode: true,
  json: false,
  home: HOME,
  interactive: false,
});

/** The installer's own line, for a Mac with Apple silicon. */
export function placedLine(): string {
  const script = readFileSync(join(import.meta.dir, "../../install.sh"), "utf8");
  const line = PLACED.exec(script)?.[1];
  if (line === undefined) throw new Error("install.sh no longer says what it placed as expected");
  return line
    .replace("$version", terminal.render(programVersion().doc))
    .replace("$os", "darwin")
    .replace("$cpu", "arm64");
}

/** The first install on a Mac with Claude Code and no settings yet, `~/.local/bin` not yet in the PATH. */
function installed(): string[] {
  const added = { status: "added", copy: undefined, off: undefined } as const;
  const file = join(HOME, ".claude", "settings.json");
  const doc = installDoc([{ agent: CLAUDE_CODE, file, done: added }], [CLAUDE_CODE], HOME, false);
  return [placedLine(), ...terminal.render(doc).split("\n")];
}

export const programShows = (): Shown => ({
  install: installed(),
  // What the program lets a narrow window drop, the page drops too.
  statusColumns: COLUMNS.map(({ head, drop }) => ({ head, spare: drop !== undefined })),
});
