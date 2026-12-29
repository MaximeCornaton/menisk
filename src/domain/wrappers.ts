import { COMMAND, NO_OPTIONS, type Options, optionsFrom } from "./options.ts";
import { isTool } from "./tool-reading.ts";
import { isShellLine, nameOf } from "./words.ts";

/** What xargs, find and parallel give their command in place of the words they read: unknown, and computed. */
export const XARGS_TARGETS = "$(xargs)";

/** What ends the command of `parallel` and starts what it reads: words, or files of words. */
const PARALLEL_READS: readonly string[] = [":::", "::::"];
/** What ends the clause of a `find`, and what stands there for the file found. */
const CLAUSE_END = ";";
const CLAUSE_END_OF_ALL = "+";
const CLAUSE_ENDS: readonly string[] = [CLAUSE_END, CLAUSE_END_OF_ALL];
const PLACE_OF_FILE = "{}";
/** The words that are the wrappers' own: they stand around a command, and are never a value it is given. */
export const WRAPPER_WORDS: ReadonlySet<string> = new Set([
  XARGS_TARGETS,
  ...PARALLEL_READS,
  ...CLAUSE_ENDS,
  PLACE_OF_FILE,
]);

/** The options of `env` that split a text into the words of a command. */
const SPLIT = "-S";
const SPLIT_LONG = "--split-string";

/**
 * The rule of `env` for a variable, which is not the shell's: any argument that holds a `=` which is not its first
 * character.
 */
const isEnvAssignment = (word: string): boolean => word.indexOf("=") > 0;

/** The indexes of the arguments of a command in the words a wrapper was given, `to` being the first word after them. */
export interface Span {
  from: number;
  to: number;
}

/** The command that a wrapper starts, and what it gives it. */
interface Unwrapped {
  /** The command, its program first. */
  words: readonly string[];
  /** The `NAME=value` words that the wrapper gave it, as written. */
  assignments: readonly string[];
  /** Where those stand in the words the wrapper was given; none when they are inside one word. */
  assignedAt: number | undefined;
  /** Where the arguments of the command lie in the words the wrapper was given; none when they are inside one word. */
  span: Span | undefined;
  /**
   * The wrapper picks what the program runs in, as `uv run` picks an environment: it is not the command its words are
   * alone.
   */
  otherCommand?: true;
}

/**
 * Reads the words of a line that starts with the wrapper. Undefined when it cannot place the command: an option its table
 * does not know, one that moves the folder, one that runs the command more than once at a time, or no command at all.
 * The line is then judged as written, as for any shell: in doubt it passes.
 */
type Wrapper = (words: readonly string[]) => Unwrapped | undefined;

/**
 * The command that stands from `at` to `to` in `words`, followed by what the wrapper reads for it. The words from
 * `assignedAt` to the command are the variables the wrapper gives it.
 */
function behind(
  words: readonly string[],
  at: number,
  to = words.length,
  adds: readonly string[] = [],
  assignedAt = at,
): Unwrapped | undefined {
  if (at >= to) return undefined;
  return {
    words: [...words.slice(at, to), ...adds],
    assignments: words.slice(assignedAt, at),
    assignedAt,
    span: { from: at + 1, to },
  };
}

/** A wrapper that has options, and a command after them. */
const plain =
  (table: Options): Wrapper =>
  (words) => {
    const read = optionsFrom(words, 1, table);
    return read && behind(words, read.at);
  };

const NICE: Options = { flags: [], valued: ["-n", "--adjustment"], alsoFlags: /^--?\d+$/ };
const TIMEOUT: Options = {
  flags: ["-f", "-p", "-v", "--foreground", "--preserve-status", "--verbose"],
  valued: ["-k", "--kill-after", "-s", "--signal"],
};
const DURATION = /^[\d.]+[smhd]?$/;
const CAFFEINATE: Options = { flags: ["-d", "-i", "-m", "-s", "-u"], valued: ["-t", "-w"] };
const STDBUF: Options = {
  flags: [],
  valued: ["-i", "-o", "-e", "--input", "--output", "--error"],
};
const TIME: Options = {
  flags: ["-l", "-p", "-a", "-h", "-v", "--verbose", "--portability", "--append"],
  valued: ["-o", "-f", "--output", "--format"],
};
/** `-i`, `-e`, `-l` and the long forms `--replace`, `--eof`, `--max-lines` take their value in a way a table cannot say. */
const XARGS: Options = {
  flags: ["-0", "-o", "-p", "-r", "-t", "-x", "--null", "--no-run-if-empty", "--open-tty"],
  valued: [
    ...[..."adEIJLnPRSs"].map((letter) => `-${letter}`),
    ...["--arg-file", "--delimiter", "--max-args", "--max-procs", "--max-chars"],
  ],
  sameAs: {
    "--arg-file": "-a",
    "--delimiter": "-d",
    "--max-args": "-n",
    "--max-procs": "-P",
    "--max-chars": "-s",
  },
};
const PARALLEL: Options = {
  flags: ["-k", "--keep-order", "--will-cite", "--no-notice", "--silent"],
  valued: ["-j", "--jobs", "-n", "--max-args", "-a", "--arg-file"],
  sameAs: { "--jobs": "-j", "--max-args": "-n", "--arg-file": "-a" },
};
/** Only a command that runs one at a time is the one instance a line is judged as. */
const ONE_AT_A_TIME = "1";

/**
 * `env` gives a command variables, and `-S` hands it a whole command line in one word. `-C` and `-P` are not here: the
 * first moves the folder, the second the programs found.
 */
const ENV: Options = {
  flags: ["-i", "-", "--ignore-environment"],
  valued: ["-u", "--unset", SPLIT, SPLIT_LONG],
  sameAs: { "--unset": "-u", [SPLIT_LONG]: SPLIT },
};
/** A word `env -S` splits on spaces: one that holds a quote or a backslash is read by `env` with rules of its own. */
const NEEDS_ITS_RULES = /['"\\]/;

/** After `-m`, the module is the program. */
const MODULE = ["-m", "--module"];
const PYTHON: Options = {
  flags: ["-B", "-E", "-I", "-O", "-P", "-b", "-q", "-s", "-u", "-v"],
  valued: ["-W", "-X"],
  ends: ["-m"],
};
const UV_RUN: Options = {
  flags: [
    ...["-q", "--quiet", "-v", "--verbose", "-n", "--no-cache", "--frozen", "--locked"],
    ...["--offline", "--isolated", "--exact", "--no-sync", "--no-project", "--no-dev"],
    ...["--all-extras", "--all-packages", "--all-groups", "--dev", "--active"],
  ],
  valued: [
    ...["-p", "--python", "--package", "--env-file", "-w", "--with", "--with-editable"],
    ...["--with-requirements", "--extra", "--group", "--only-group", "--no-group", "--index-url"],
  ],
  ends: MODULE,
};
const UVX: Options = {
  flags: ["-q", "-v", "--isolated", "--offline"],
  valued: ["-p", "--python", "--from", "--with"],
};
const COVERAGE_RUN: Options = {
  flags: ["-a", "--append", "--branch", "--parallel-mode", "-p"],
  valued: ["--source", "--omit", "--include", "--data-file", "--rcfile"],
  ends: ["-m"],
};
const POETRY_RUN: Options = { flags: ["-q", "-v", "-vv", "--no-ansi"], valued: [] };
const PDM_RUN: Options = { flags: ["-v"], valued: ["--venv"] };
interface Launcher {
  program: string;
  /** Its program may be named with a version, as `python3.12`. */
  versioned?: true;
  /** The words that must follow the program, as `run` of `uv run`. */
  verbs: readonly string[];
  options: Options;
}

/** The programs that start a tool in an environment of their own, a shell given a script included. */
export const LAUNCHERS: readonly Launcher[] = [
  { program: "python", versioned: true, verbs: [], options: PYTHON },
  { program: "uv", verbs: ["run"], options: UV_RUN },
  { program: "uv", verbs: ["tool", "run"], options: UVX },
  { program: "uvx", verbs: [], options: UVX },
  { program: "poetry", verbs: ["run"], options: POETRY_RUN },
  { program: "pdm", verbs: ["run"], options: PDM_RUN },
  { program: "hatch", verbs: ["run"], options: NO_OPTIONS },
  { program: "pipenv", verbs: ["run"], options: NO_OPTIONS },
  { program: "coverage", verbs: ["run"], options: COVERAGE_RUN },
  { program: "bash", verbs: [], options: NO_OPTIONS },
  { program: "sh", verbs: [], options: NO_OPTIONS },
];

const VERSION = /^[\d.]*$/;
const isNamed = ({ program, versioned }: Launcher, name: string) =>
  versioned
    ? name.startsWith(program) && VERSION.test(name.slice(program.length))
    : name === program;

/**
 * The one reader of the launchers of a program, after their verbs. A launcher is placed only before a program Menisk
 * knows: any other word may be a script of the project's own, and the line is then judged as written. An option that
 * moves the folder is in no table.
 */
const launching =
  (launchers: readonly Launcher[]): Wrapper =>
  (words) => {
    const found = launchers.find(({ verbs }) => verbs.every((verb, at) => words[at + 1] === verb));
    if (!found) return undefined;
    const read = optionsFrom(words, 1 + found.verbs.length, found.options);
    const program = words[read?.at ?? words.length];
    if (!read || program === undefined || !(isTool(program) || wrapperOf([program])))
      return undefined;
    const inner = behind(words, read.at);
    return inner && { ...inner, otherCommand: true };
  };

const env: Wrapper = (words) => {
  const read = optionsFrom(words, 1, ENV);
  if (!read) return undefined;
  const text = read.given.get(SPLIT);
  if (text !== undefined) return envSplit(text, words.slice(read.at));
  const at = leadingAssignments(words, read.at);
  return behind(words, at, words.length, [], read.at);
};

/** `env -S 'A=1 npx jest' more`: the command is inside a word, and has no place in the line. */
function envSplit(text: string, more: readonly string[]): Unwrapped | undefined {
  if (NEEDS_ITS_RULES.test(text)) return undefined;
  const inner = [...text.split(/\s+/).filter(Boolean), ...more];
  const at = leadingAssignments(inner, 0);
  if (at >= inner.length) return undefined;
  const assignments = inner.slice(0, at);
  return { words: inner.slice(at), assignments, assignedAt: undefined, span: undefined };
}

/** The index of the first word, from `from`, that is not an assignment. */
function leadingAssignments(words: readonly string[], from: number): number {
  let at = from;
  while (isEnvAssignment(words[at] ?? "")) at++;
  return at;
}

const timeout: Wrapper = (words) => {
  const read = optionsFrom(words, 1, TIMEOUT);
  if (!read || !DURATION.test(words[read.at] ?? "")) return undefined;
  return behind(words, read.at + 1);
};

const xargs: Wrapper = (words) => {
  const read = optionsFrom(words, 1, XARGS);
  if (!read || !runsOneAtATime(read.given.get("-P"), true)) return undefined;
  return behind(words, read.at, words.length, [XARGS_TARGETS]);
};

const parallel: Wrapper = (words) => {
  const read = optionsFrom(words, 1, PARALLEL);
  if (!read || !runsOneAtATime(read.given.get("-j"), false)) return undefined;
  const end = words.findIndex((word, at) => at >= read.at && PARALLEL_READS.includes(word));
  // A command in one word that holds a space is a line for a shell.
  if (isShellLine(words[read.at] ?? "")) return undefined;
  return behind(words, read.at, end < 0 ? words.length : end, [XARGS_TARGETS]);
};

/** Whether the number of commands run together is one. Not told, it is what the program does by default. */
function runsOneAtATime(given: string | undefined, oneByDefault: boolean): boolean {
  return given === undefined ? oneByDefault : given === ONE_AT_A_TIME;
}

const CLAUSES = ["-exec", "-ok"];
/** They start the command in the folder of the file found, not in this one. */
const CLAUSES_THAT_MOVE = ["-execdir", "-okdir"];
const EVERY_CLAUSE = [...CLAUSES, ...CLAUSES_THAT_MOVE];

/** `find ... -exec CMD {} ;` or `+`: exactly one clause is read, and the files it names are what the command is given. */
const find: Wrapper = (words) => {
  const clauses = words.flatMap((word, at) => (EVERY_CLAUSE.includes(word) ? [at] : []));
  const [clause] = clauses;
  if (clauses.length !== 1 || clause === undefined) return undefined;
  if (CLAUSES_THAT_MOVE.includes(words[clause] ?? "")) return undefined;
  const end = words.findIndex((word, at) => at > clause && CLAUSE_ENDS.includes(word));
  if (end < 0) return undefined;
  const file = words[end - 1] === PLACE_OF_FILE;
  // `+` ends the line of files: the program it starts has `{}` right before it, or find refuses the line.
  if (words[end] === CLAUSE_END_OF_ALL && !file) return undefined;
  return behind(words, clause + 1, file ? end - 1 : end, [XARGS_TARGETS]);
};

/**
 * Normaliser table: the programs that start another one and leave what it does as it is, each a file of its name (a word
 * that only the shell reads is `shell-line.ts`'s). Each reads its own options and answers `undefined` for what it cannot place. With `LAUNCHERS`, the only place that knows their names.
 */
const WRAPPERS: ReadonlyMap<string, Wrapper> = new Map<string, Wrapper>([
  ["nice", plain(NICE)],
  ["timeout", timeout],
  ["gtimeout", timeout],
  ["nohup", plain(NO_OPTIONS)],
  ["command", plain(COMMAND)],
  ["caffeinate", plain(CAFFEINATE)],
  ["stdbuf", plain(STDBUF)],
  ["time", plain(TIME)],
  ["env", env],
  ["xargs", xargs],
  ["find", find],
  ["parallel", parallel],
]);

/** The wrapper a line starts with, if any. */
export function wrapperOf(words: readonly string[]): Wrapper | undefined {
  const name = nameOf(words[0]);
  const launchers = LAUNCHERS.filter((launcher) => isNamed(launcher, name));
  return launchers.length > 0 ? launching(launchers) : WRAPPERS.get(name);
}
