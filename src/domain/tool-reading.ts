/**
 * The one reader of the words of a tool of `tools.ts`. It names no tool: what differs between two of them is their data
 * (`tests/domain/tools.test.ts`). Pure, and it reads a line once, however many rules ask for it.
 */
import { HEAVY_CLASSES, type HeavyClass, JS, TOOLS, type Tool } from "./tools.ts";
import { isShellLine, nameOf, SEPARATORS } from "./words.ts";

export interface ToolReading {
  tool: Tool;
  /** A heavy class; `general`, for the expressions to say; else a question, or nothing heavy (`quiet`). */
  what: HeavyClass | "question" | "quiet" | "general";
  /** It would not end by itself. */
  stays: boolean;
  /** The index of the program in the words, past the runners of JavaScript. */
  program: number;
  /** The indexes of the options that start with a slash: they are no path. */
  slashed: ReadonlySet<number>;
  /** The words that may name what runs: every one that is neither an option nor the value of one. */
  targets: readonly string[];
}

/** The tool as one of its programs: with the words that take a value for that one alone. */
function asProgram(tool: Tool, program: string): Tool {
  const own = tool.ownValued?.get(program);
  return own ? { ...tool, valued: [...(tool.valued ?? []), ...own] } : tool;
}
const BY_PROGRAM: ReadonlyMap<string, Tool> = new Map(
  TOOLS.flatMap((tool) =>
    tool.programs.map((program) => [program, asProgram(tool, program)] as const),
  ),
);

/** The name of a program without the version it may be given, as in `webpack@5`. */
function unversioned(word?: string): string {
  const name = nameOf(word);
  const at = name.indexOf("@", 1);
  return at < 0 ? name : name.slice(0, at);
}
const toolNamed = (word?: string): Tool | undefined => BY_PROGRAM.get(unversioned(word));
/** The last part of `:app:test`, `docs:build` or `quarkus:dev`. */
const lastPart = (word: string) => word.slice(word.lastIndexOf(":") + 1);

/** Whether a word names a program of the table. */
export const isTool = (word: string): boolean => toolNamed(word) !== undefined;

const RUNNERS: ReadonlySet<string> = new Set(JS.runners);
const RUN_VERBS: ReadonlySet<string> = new Set(JS.runVerbs);
const EXEC_VERBS: ReadonlySet<string> = new Set(JS.execVerbs);
const PROGRAM_RUNNERS: ReadonlySet<string> = new Set(JS.programRunners);
const READ_PAST_PROGRAM: ReadonlySet<string> = new Set(JS.readPastProgram);
/** The programs that a script of a package may be. */
const JAVASCRIPT: ReadonlySet<string> = new Set(
  TOOLS.flatMap(({ language, programs }) => (language === "JavaScript" ? programs : [])),
);

const runnerTakesValue = (runner: string, word: string): boolean =>
  BY_PROGRAM.get(runner)?.valued?.includes(word) === true;

interface Option {
  name: string;
  /** The value written with it: after `=` or `:`, or glued to its letter as in `-kname`. */
  value?: string;
}

const takesValue = (tool: Tool, name: string): boolean =>
  [tool.valued, tool.targetOptions].some((list) => list?.includes(name) === true);

const withValue = (name: string, value: string): Option => (value ? { name, value } : { name });

function optionOf(tool: Tool, word: string): Option {
  const letter = word.slice(0, 2);
  const glued =
    word.length > 2 && word[1] !== "-" && takesValue(tool, letter) && !takesValue(tool, word);
  if (glued) return { name: letter, value: word.slice(2) };
  const join = word.search(/[=:]/);
  return join < 0 ? { name: word } : { name: word.slice(0, join), value: word.slice(join + 1) };
}

/** The program a path into a package is, when a script of a package may be that program. */
function packagedProgram(word = ""): string | undefined {
  const [, name] = JS.packageScript.exec(word) ?? [];
  return name !== undefined && JAVASCRIPT.has(name) ? name : undefined;
}

/** The program a line runs, and how it is reached. */
export interface Run {
  /** The index of the word that names it. */
  at: number;
  /** Its name, without folder or version: of a script of a package that node runs, that of the program it is. */
  name: string;
  /** A runner may start a script of the project by this name, or hand it to a shell. */
  mayBeScript: boolean;
  /** A runner reads the options that follow the program, up to a `--` that it keeps for itself. */
  runnerReadsOn: boolean;
}

/**
 * What stands after a runner: where what it starts is, what its words say of it, and those of them that have their value
 * in the next word. The one walk of the words of a runner.
 */
function pastRunner(words: readonly string[], from: number, runner: string) {
  const shell = JS.shellWords.get(runner);
  let at = from;
  let verb: string | undefined;
  let toShell = false;
  const valued: number[] = [];
  for (;;) {
    const word = words[at] ?? "";
    toShell ||= shell?.includes(word) === true;
    if (runnerTakesValue(runner, word)) {
      valued.push(at);
      at += 2;
    } else if (RUN_VERBS.has(word)) {
      verb ??= word;
      at++;
    } else if (word.startsWith("-")) at++;
    else break;
  }
  const exec = verb !== undefined && EXEC_VERBS.has(verb);
  return {
    at,
    valued,
    // A path into a package is that file, whatever scripts the project has.
    mayBeScript:
      toShell || !(exec || PROGRAM_RUNNERS.has(runner) || packagedProgram(words[at]) !== undefined),
    runnerReadsOn: exec && READ_PAST_PROGRAM.has(runner),
  };
}

/**
 * What node is given at `from`: where its options end, those that have their value in the next word, and the name of
 * the program when the script there is that of a package. An option that makes node wait or ask leaves the line one of
 * node.
 */
function pastNode(words: readonly string[], from: number) {
  const node = toolNamed(JS.runtime);
  const valued: number[] = [];
  let at = from + 1;
  for (let word = words[at] ?? ""; node && word.startsWith("-"); word = words[at] ?? "") {
    const { name, value } = optionOf(node, word);
    if (node.stays?.includes(name) || node.questions?.includes(name)) break;
    if (value === undefined && takesValue(node, name)) valued.push(at++);
    at++;
  }
  return { at, valued, script: packagedProgram(words[at]) };
}

/**
 * The one answer to "which program does this line run, and how was it reached": past the runners, when what stands after
 * one is a tool, then past node, when it runs the script of a package.
 */
export function runOf(words: readonly string[]): Run {
  let run = { at: 0, name: unversioned(words[0]), mayBeScript: false, runnerReadsOn: false };
  let mayBeScript = false;
  let runnerReadsOn = false;
  for (let at = 0, runner = run.name; RUNNERS.has(runner); runner = unversioned(words[at])) {
    const past = pastRunner(words, at + 1, runner);
    at = past.at;
    mayBeScript ||= past.mayBeScript;
    runnerReadsOn ||= past.runnerReadsOn;
    const word = words[at] ?? "";
    // A line for a shell is no program, whatever its last path names.
    if (isShellLine(word) || !isTool(word)) break;
    run = { at, name: unversioned(word), mayBeScript, runnerReadsOn };
  }
  const past = run.name === JS.runtime ? pastNode(words, run.at) : undefined;
  return past?.script ? { ...run, at: past.at, name: past.script } : run;
}

/**
 * What writes an option with the value that was its next word. The name of no option holds it, so a rule tells such a value from
 * one written with `=`.
 */
export const JOINED = "+";
/** The word written as an option, of the same length: a rule reads past it. */
const asOption = (word: string) => `-${word.slice(1)}`;

/**
 * The line as the expressions of the rules read it: what stands before a program and is none of it is written as an
 * option, a runner's word with its value as one. Each word keeps its place, so that where a rule found its command is
 * where it stands in the line. What was read as the words of a runner or of node is not read again from among them.
 */
export function asRulesRead(line: string): string {
  const words = line.split(" ");
  const read = [...words];
  /** The places of the words that are written with the one before them. */
  const joined = new Set<number>();
  /** Writes the word at `at` as an option, with the value that follows it, if any, as its own. */
  const asOneOption = (at: number) => {
    read[at] = asOption(words[at] ?? "");
    const value = words[at + 1];
    // A sign that ends the command is no value.
    if (value && !SEPARATORS.includes(value.charAt(0))) joined.add(at + 1);
  };
  for (let at = 0; at < words.length; at++) {
    const name = unversioned(words[at]);
    if (RUNNERS.has(name)) {
      const { at: end, valued } = pastRunner(words, at + 1, name);
      valued.forEach(asOneOption);
      // The word that ended them may be a runner too.
      at = end - 1;
    } else if (name === JS.runtime) {
      const { at: end, valued, script } = pastNode(words, at);
      if (script) {
        read[at] = asOption(words[at] ?? "");
        valued.forEach(asOneOption);
        const path = words[end] ?? "";
        read[end] = "/".repeat(path.length - script.length) + script;
      }
      at = end - 1;
    }
  }
  return read.map((word, at) => (at === 0 ? "" : joined.has(at) ? JOINED : " ") + word).join("");
}

/** An option of the line, and a word that is a task: what questions and things that stay are looked for in. */
type Said = { option: Option } | { verb: string };

/**
 * The options that one word holds: several when the tool reads letters written together, up to one that takes a value,
 * which the rest of the word is.
 */
function optionsOf(tool: Tool, word: string): readonly Option[] {
  if (!tool.clusters || !/^-[A-Za-z]{2}/.test(word)) return [optionOf(tool, word)];
  const options: Option[] = [];
  for (let at = 1; at < word.length; at++) {
    const name = `-${word[at]}`;
    if (takesValue(tool, name)) return [...options, withValue(name, word.slice(at + 1))];
    options.push({ name });
  }
  return options;
}

/** The class that a word names as a task of the tool: by itself, or as a variant of a heavy word. */
function classOfTask(tool: Tool, word: string): HeavyClass | undefined {
  const name = tool.task?.(word) ?? word;
  const { variant, heavy = {} } = tool;
  return HEAVY_CLASSES.find((heavyClass) =>
    heavy[heavyClass]?.some(
      (known) =>
        name === known || (name.startsWith(known) && variant?.test(name.slice(known.length))),
    ),
  );
}

/**
 * A word that gives a variable, a number as the value of `-j`, or one the shell computes whole, as `$(nproc)`: none is a
 * task.
 */
const NO_TASK = /=|^\d+\w?$|^(\$\(.*\)|\$\{?\w+\}?|`.*`)$/;

/** Reads the words that follow the program, once each: what every question on the line is answered from. */
class Walk {
  readonly said: Said[] = [];
  /** The classes its words named. */
  readonly classes = new Set<HeavyClass>();
  /** What its target options were given. */
  readonly chosen: string[] = [];
  readonly targets: string[] = [];
  readonly slashed = new Set<number>();
  hasTask = false;
  /** The next word that is no option may be a task. */
  #open = true;
  /** The last option that takes words: its value while it is `owed`, then the targets of a target option. */
  #taker: { name: string; owed: boolean } | undefined;

  constructor(
    private readonly tool: Tool,
    line: readonly string[],
    from: number,
  ) {
    for (let at = from; at < line.length; at++) this.#read(line[at] ?? "", at);
  }

  #read(word: string, at: number): void {
    const taker = this.#taker;
    if (taker?.owed) {
      this.#taker = { name: taker.name, owed: false };
      this.#choose(taker.name, word);
    } else if (word === "--") {
      // No word is a task past it.
      this.#open = false;
      this.#taker = undefined;
    } else if (this.tool.slashOption?.test(word)) {
      this.slashed.add(at);
      this.#option(word);
    } else if (word.startsWith("-") || word.startsWith("+") || takesValue(this.tool, word)) {
      // A word that takes a value is read as an option is, as `workspace` of yarn.
      this.#option(word);
    } else if (taker && this.tool.targetOptions?.includes(taker.name)) this.chosen.push(word);
    else this.#positional(word);
  }

  #choose(option: string, value: string): void {
    if (this.tool.targetOptions?.includes(option)) this.chosen.push(value);
  }

  #option(word: string): void {
    const { tool } = this;
    // An option that is heavy is one of the tool's own only before its first task.
    const found = this.hasTask ? undefined : classOfTask(tool, word);
    if (found) this.classes.add(found);
    this.#taker = undefined;
    for (const option of optionsOf(tool, word)) {
      const { name, value } = option;
      this.said.push({ option });
      if (!takesValue(tool, name)) continue;
      this.#taker = { name, owed: value === undefined };
      if (value !== undefined) this.#choose(name, value);
    }
  }

  #positional(word: string): void {
    const { tool } = this;
    this.targets.push(word);
    if (!this.#open || NO_TASK.test(word)) return;
    // A task may name what it is of first, as `docs:build`.
    const found = classOfTask(tool, word) ?? classOfTask(tool, lastPart(word));
    if (found) this.classes.add(found);
    this.hasTask = true;
    this.#open = tool.every === true || tool.grouping?.includes(word) === true;
    this.said.push({ verb: word });
  }
}

/** Whether a list of the table, options and tasks, holds what was said. */
function names(tool: Tool, list: readonly string[], said: Said): boolean {
  if ("option" in said) return list.includes(said.option.name);
  return list.includes(lastPart(tool.task?.(said.verb) ?? said.verb));
}

/** An option turned off: `--no-watch`, `--watch=false`, `--watch false`. */
const turnsOff = (stays: readonly string[], { name, value }: Option, next: string): boolean =>
  (name.startsWith("--no-") && stays.includes(name.replace("--no-", "--"))) ||
  (stays.includes(name) && (value ?? next) === "false");

function isStaying(tool: Tool, said: readonly Said[], line: readonly string[]): boolean {
  const stays = tool.stays ?? [];
  const after = new Map(line.map((word, at) => [word, line[at + 1] ?? ""]));
  const off = new Set<string>();
  for (const one of said) {
    if (!("option" in one)) continue;
    const { name } = one.option;
    if (turnsOff(stays, one.option, after.get(name) ?? "")) off.add(name.replace("--no-", "--"));
  }
  return said.some(
    (one) => names(tool, stays, one) && !("option" in one && off.has(one.option.name)),
  );
}

function whatOf(tool: Tool, walk: Walk): ToolReading["what"] {
  const { questions = [], idle = [] } = tool;
  if (walk.said.some((one) => names(tool, questions, one))) return "question";
  if (tool.general) return "general";
  if (walk.chosen.length > 0 && walk.chosen.every((target) => idle.includes(target)))
    return "quiet";
  const heavy = HEAVY_CLASSES.find((heavyClass) => walk.classes.has(heavyClass));
  if (heavy) return heavy;
  const bare = tool.bare && (!tool.heavy || !walk.hasTask) ? tool.bare : undefined;
  return bare ?? "quiet";
}

/** What was read of each line: every rule of the tools asks for the same one. */
const READINGS = new WeakMap<readonly string[], ToolReading | undefined>();

/** What a line of a tool of the table is; undefined when its program is none of them. */
export function readTool(line: readonly string[]): ToolReading | undefined {
  if (!READINGS.has(line)) READINGS.set(line, readingOf(line));
  return READINGS.get(line);
}

function readingOf(line: readonly string[]): ToolReading | undefined {
  const { at: program, name } = runOf(line);
  const tool = BY_PROGRAM.get(name);
  if (!tool) return undefined;
  const walk = new Walk(tool, line, program + 1);
  const { slashed, targets } = walk;
  const stays = isStaying(tool, walk.said, line);
  return { tool, what: whatOf(tool, walk), stays, program, slashed, targets };
}
