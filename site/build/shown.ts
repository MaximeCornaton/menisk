// What the page shows of the program, as the plugin that the build and the server of the site load (bunfig.toml):
// `program:shown` is made from the program's own code.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BunPlugin } from "bun";
import { CLAUDE_CODE } from "../../src/adapters/agents/claude.ts";
import { AGENTS } from "../../src/adapters/agents/index.ts";
import { installDoc } from "../../src/cli/install.ts";
import { terminalOf } from "../../src/cli/terminal/terminal.ts";
import { programVersion } from "../../src/cli/version.ts";
import { MORE, type Shown } from "../shown.ts";

/** The line of install.sh that says what it placed. */
const PLACED = /^ *echo "(\$version .*)"$/m;
/** The path of the module this plugin makes. */
export const SHOWN = "program:shown";
const NAMESPACE = "program";

/** The terminal the install line is run in: a person's, without colours, as wide as one may be. */
const TERMINAL = terminalOf({
  tty: true,
  columns: Number.MAX_SAFE_INTEGER,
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
    .replace("$version", TERMINAL.render(programVersion().doc))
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
  return [placedLine(), TERMINAL.render(doc.slice(0, 1)), MORE];
}

export const programShows = (): Shown => ({
  install: installed(),
  agents: AGENTS.map(({ name, shortName, tried = false }) => ({ name, short: shortName, tried })),
});

export default {
  name: "menisk-shown",
  setup(build) {
    build.onResolve({ filter: new RegExp(`^${SHOWN}$`) }, ({ path }) => ({
      path,
      namespace: NAMESPACE,
    }));
    build.onLoad({ filter: /.*/, namespace: NAMESPACE }, () => ({
      // A module of JavaScript: the runtime of the tests reads no `json` from a plugin.
      contents: `export default ${JSON.stringify(programShows())};`,
      loader: "js",
    }));
  },
} satisfies BunPlugin;
