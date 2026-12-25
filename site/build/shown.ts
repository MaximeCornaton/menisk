// What the page shows of the program, as the plugin that the build and the server of the site load (bunfig.toml):
// `program:shown` is made from the program's own code.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BunPlugin } from "bun";
import { CLAUDE_CODE } from "../../src/adapters/agents/claude.ts";
import { installDoc } from "../../src/cli/install.ts";
import { COLUMNS } from "../../src/cli/status.ts";
import { terminalOf } from "../../src/cli/terminal/terminal.ts";
import { programVersion } from "../../src/cli/version.ts";
import type { Shown } from "../shown.ts";

/** The line of install.sh that says what it placed. */
const PLACED = /^ *echo "(\$version .*)"$/m;
/** What says, in a sample of the site or of the docs, that the program prints more than is shown. */
export const MORE = "…";
/** The path of the module this plugin makes. */
const SHOWN = /^program:shown$/;
const NAMESPACE = "program";

const terminal = terminalOf({
  tty: true,
  columns: undefined,
  plain: true,
  unicode: true,
  json: false,
  home: "",
  interactive: false,
});

/** The installer's own line, for a Mac with Apple silicon. */
function placedLine(): string {
  const script = readFileSync(join(import.meta.dir, "../../install.sh"), "utf8");
  const line = PLACED.exec(script)?.[1];
  if (line === undefined) throw new Error("install.sh no longer says what it placed as expected");
  return line
    .replace("$version", terminal.render(programVersion().doc))
    .replace("$os", "darwin")
    .replace("$cpu", "arm64");
}

/**
 * The beginning of what the first install on a Mac with Claude Code prints: the installer's line, then what
 * `menisk install` sums up.
 */
function installed(): string[] {
  const added = { status: "added", copy: undefined, off: undefined } as const;
  // The summary names no path, so none is given.
  const doc = installDoc([{ agent: CLAUDE_CODE, file: "", done: added }], [CLAUDE_CODE], "", false);
  return [placedLine(), terminal.render(doc.slice(0, 1)), MORE];
}

export const programShows = (): Shown => ({
  install: installed(),
  // What the program lets a narrow window drop, the page drops too.
  statusColumns: COLUMNS.map(({ head, drop }) => ({ head, spare: drop !== undefined })),
});

export default {
  name: "menisk-shown",
  setup(build) {
    build.onResolve({ filter: SHOWN }, ({ path }) => ({ path, namespace: NAMESPACE }));
    build.onLoad({ filter: /.*/, namespace: NAMESPACE }, () => ({
      // A module of JavaScript: the runtime of the tests reads no `json` from a plugin.
      contents: `export default ${JSON.stringify(programShows())};`,
      loader: "js",
    }));
  },
} satisfies BunPlugin;
