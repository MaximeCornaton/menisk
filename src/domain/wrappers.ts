import { ASSIGNMENT, isShellLine, nameOf } from "./words.ts";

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
  /** Where the arguments of the command lie in the words the wrapper was given; none when they are inside one word. */
  span: Span | undefined;
}

/**
 * Reads the words of a line that starts with the wrapper. Undefined when it cannot place the command: an option its table
 * does not know, one that moves the folder, one that runs the command more than once at a time, or no command at all.
 * The line is then judged as written, as for any shell: in doubt it passes.
 */
type Wrapper = (words: readonly string[]) => Unwrapped | undefined;

/** The options of a wrapper. A word starting with `-` that is not here makes the wrapper unable to place its command. */
interface Options {
  /** Take no value. */
  flags: readonly string[];
  /** Take a value, the next word or the rest of their own: `-n 1`, `-n1`, `--max-args=1`. */
  valued: readonly string[];
  /** Flags that are written in a way a list cannot say. */
  alsoFlags?: RegExp;
  /** The options that go by two names, each long name with the one it is read as: given twice, the last one wins. */
  sameAs?: Readonly<Record<string, string>>;
}

interface Read {
  /** The first word that is not an option. */
  at: number;
  /** The value each option that takes one was given. */
  given: ReadonlyMap<string, string>;
}

const NO_OPTIONS: Options = { flags: [], valued: [] };

/** Passes the options that stand from `from`; undefined at one the table does not know. */
function optionsFrom(words: readonly string[], from: number, table: Options): Read | undefined {
  const given = new Map<string, string>();
  const give = (name: string, value: string) => given.set(table.sameAs?.[name] ?? name, value);
  let at = from;
  for (;;) {
    const word = words[at] ?? "";
    if (word === "--") return { at: at + 1, given };
    if (!word.startsWith("-") || word === "-") return { at, given };
    const equals = word.indexOf("=");
    const name = equals < 0 ? word : word.slice(0, equals);
    const glued = equals < 0 ? undefined : word.slice(equals + 1);
    if (table.flags.includes(word) || table.alsoFlags?.test(word)) at++;
    else if (table.valued.includes(word)) {
      const value = words[at + 1];
      if (value === undefined) return undefined;
      give(word, value);
      at += 2;
    } else if (glued !== undefined && name.startsWith("--") && table.valued.includes(name)) {
      give(name, glued);
      at++;
    } else {
      const short = word.slice(0, 2);
      if (word.startsWith("--") || word.length <= 2 || !table.valued.includes(short))
        return undefined;
      give(short, word.slice(2));
      at++;
    }
  }
}

/** The command that stands from `at` to `to` in `words`, followed by what the wrapper reads for it. */
function behind(
  words: readonly string[],
  at: number,
  to = words.length,
  adds: readonly string[] = [],
  assignments: readonly string[] = [],
): Unwrapped | undefined {
  if (at >= to) return undefined;
  return { words: [...words.slice(at, to), ...adds], assignments, span: { from: at + 1, to } };
}

/** A wrapper that has options, and a command after them. */
const plain =
  (table: Options): Wrapper =>
  (words) => {
    const read = optionsFrom(words, 1, table);
    return read && behind(words, read.at);
  };

const NICE: Options = { flags: [], valued: ["-n", "--adjustment"], alsoFlags: /^-\d+$/ };
const TIMEOUT: Options = {
  flags: ["--foreground", "--preserve-status", "-v", "--verbose"],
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
  flags: ["-i", "--ignore-environment"],
  valued: ["-u", "--unset", SPLIT, SPLIT_LONG],
  sameAs: { "--unset": "-u", [SPLIT_LONG]: SPLIT },
};
/** A word `env -S` splits on spaces: one that holds a quote or a backslash is read by `env` with rules of its own. */
const NEEDS_ITS_RULES = /['"\\]/;

const env: Wrapper = (words) => {
  const read = optionsFrom(words, 1, ENV);
  if (!read) return undefined;
  const text = read.given.get(SPLIT);
  if (text !== undefined) return envSplit(text, words.slice(read.at));
  const at = leadingAssignments(words, read.at);
  return behind(words, at, words.length, [], words.slice(read.at, at));
};

/** `env -S 'A=1 npx jest' more`: the command is inside a word, and has no place in the line. */
function envSplit(text: string, more: readonly string[]): Unwrapped | undefined {
  if (NEEDS_ITS_RULES.test(text)) return undefined;
  const inner = [...text.split(/\s+/).filter(Boolean), ...more];
  const at = leadingAssignments(inner, 0);
  if (at >= inner.length) return undefined;
  return { words: inner.slice(at), assignments: inner.slice(0, at), span: undefined };
}

/** Whether `word`, after `previous`, holds the text that an `env` splits: the next word of `-S`, or glued to it. */
const holdsSplitText = (previous: string, word: string): boolean =>
  previous === SPLIT ||
  previous === SPLIT_LONG ||
  (word.startsWith(SPLIT) && word !== SPLIT) ||
  word.startsWith(`${SPLIT_LONG}=`);

/** The indexes of the words that an `env` of the line splits into words of their own. */
export function splitTexts(words: readonly string[]): number[] {
  const first = words.findIndex((word) => nameOf(word) === "env");
  if (first < 0) return [];
  return words.flatMap((word, at) =>
    at > first && holdsSplitText(words[at - 1] ?? "", word) ? [at] : [],
  );
}

/** The index of the first word, from `from`, that is not an assignment. */
function leadingAssignments(words: readonly string[], from: number): number {
  let at = from;
  while (ASSIGNMENT.test(words[at] ?? "")) at++;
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
 * Normaliser table: the programs that start another one and leave what it does as it is. Each reads its own options and
 * answers `undefined` for what it cannot place. The only place that knows their names.
 */
const WRAPPERS: ReadonlyMap<string, Wrapper> = new Map<string, Wrapper>([
  ["nice", plain(NICE)],
  ["timeout", timeout],
  ["gtimeout", timeout],
  ["nohup", plain(NO_OPTIONS)],
  ["exec", plain(NO_OPTIONS)],
  ["command", plain({ flags: ["-p"], valued: [] })],
  ["caffeinate", plain(CAFFEINATE)],
  ["stdbuf", plain(STDBUF)],
  ["time", plain(TIME)],
  ["env", env],
  ["xargs", xargs],
  ["find", find],
  ["parallel", parallel],
]);

/** The wrapper a line starts with, if any. */
export const wrapperOf = (words: readonly string[]): Wrapper | undefined =>
  WRAPPERS.get(nameOf(words[0]));
