const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);
/** Checkers, test runners, and the runners of the scripts a repository declares. */
const DIRECT = new Set([
  ...["tsc", "tsgo", "eslint", "oxlint", "biome", "jest", "vitest", "playwright"],
  ...["npm", "npx", "pnpm", "yarn", "bun", "bunx", "corepack"],
]);
/** A variable that a command is given: `A=1`, `A+=1`. */
export const ASSIGNS = String.raw`\w+\+?=`;
export const ASSIGNMENT = new RegExp(`^${ASSIGNS}`);
const WRAPPERS = new Set(["nice", "timeout", "gtimeout"]);
/** An option of a wrapper, or its value: a priority, a duration, a signal. */
const OF_A_WRAPPER = /^(-.*|[\d.]+[smhd]?|(SIG)?(KILL|TERM|INT|HUP))$/;
const MOVES = /^(-C|--(cwd|dir|prefix)(=|$))/;
/** An absolute path, one of a home, or one that goes up: alone, after `=`, or glued to `-p`. */
const LEADS_OUTSIDE = /(^(-\w)?|=)[/~]|(^|[/=])\.\.(\/|$)/;
const CONFIG_FILE = /\.config(\.|$)/;

/**
 * What the command does is all in its words and in the files of its repository: a known program,
 * started without a shell, that stays where it is started.
 */
export function isDirect(command: readonly string[]): boolean {
  const words = nameOf(command[0]) === "env" ? command.slice(1) : command;
  const at = words.findIndex((word) => !ASSIGNMENT.test(word));
  const others = words.toSpliced(at, 1);
  return DIRECT.has(nameOf(words[at])) && !throughShell(command) && !others.some(leadsElsewhere);
}

/** The command behind `nice` and `timeout`: the queue already gives a job its priority and its limit. */
export function withoutWrappers(command: readonly string[]): readonly string[] {
  if (!WRAPPERS.has(nameOf(command[0]))) return command;
  const at = command.findIndex((word, index) => index > 0 && !OF_A_WRAPPER.test(word));
  return at < 0 ? [] : withoutWrappers(command.slice(at));
}

/**
 * The words that start `after` this place of the line are named files, at least one of them matching
 * `file`. A word the shell has yet to compute (`$f`) is not known to be one.
 */
export function namesOnlyFiles(
  command: readonly string[],
  after: number,
  file: RegExp,
  isFolder: (path: string) => boolean,
): boolean {
  if (throughShell(command) || command.some((word) => word.startsWith("--ext"))) return false;
  let end = 0;
  const targets = command.filter((word) => {
    const start = end;
    end += word.length + 1;
    return start >= after && !word.startsWith("-") && !CONFIG_FILE.test(word);
  });
  return targets.some((target) => file.test(target)) && !targets.some(isFolder);
}

/** A shell reads its arguments as a program of its own, which the words do not show. */
function throughShell(command: readonly string[]): boolean {
  return command.some((word) => SHELLS.has(nameOf(word)));
}

/** A word that holds a space may be a whole command, as in `npx -c "cd app && tsc"`. */
function leadsElsewhere(word: string): boolean {
  return MOVES.test(word) || LEADS_OUTSIDE.test(word) || /\s/.test(word);
}

function nameOf(program = ""): string {
  return program.slice(program.lastIndexOf("/") + 1);
}
