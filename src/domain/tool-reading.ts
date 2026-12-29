/**
 * The one reader of the words of a tool of `tools.ts`. It names no tool: what differs between two of them is their data
 * (`tests/domain/tools.test.ts`). Pure, and it reads a line once, however many rules ask for it.
 */
import { HEAVY_CLASSES, type HeavyClass, JS, TOOLS, type Tool } from "./tools.ts";
import { isShellLine, nameOf } from "./words.ts";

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

const BY_PROGRAM: ReadonlyMap<string, Tool> = new Map(
  TOOLS.flatMap((tool) => tool.programs.map((program) => [program, tool] as const)),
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
const KEEP_OPTIONS: ReadonlySet<string> = new Set(JS.keepOptions);

const runnerTakesValue = (runner: string, option: string): boolean =>
  [JS.runnerValued, JS.ownValued.get(runner)].some((list) => list?.includes(option));

/** The index of the tool a line runs: past the runners, when what stands after one is a tool. */
function programOf(words: readonly string[]): number {
  let program = 0;
  let at = 0;
  for (let runner = unversioned(words[at]); RUNNERS.has(runner); runner = unversioned(words[at])) {
    at++;
    for (;;) {
      const word = words[at] ?? "";
      if (runnerTakesValue(runner, word)) at += 2;
      else if (RUN_VERBS.has(word) || word.startsWith("-")) at++;
      else break;
    }
    const word = words[at] ?? "";
    // A line for a shell is no program, whatever its last path names.
    if (isShellLine(word) || !isTool(word)) break;
    program = at;
  }
  return program;
}

interface Option {
  name: string;
  /** The value written with it: after `=` or `:`, or glued to its letter as in `-kname`. */
  value?: string;
}

/** An option of the line, and a word that is a task: what questions and things that stay are looked for in. */
type Said = { option: Option } | { verb: string };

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
    } else if (word.startsWith("-") || word.startsWith("+")) this.#option(word);
    else if (taker && this.tool.targetOptions?.includes(taker.name)) this.chosen.push(word);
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

/** The tool that would read an option added to a line, and the indexes of its program and of the first of its options. */
export interface OptionsReader {
  tool: Tool;
  program: number;
  options: number;
}

/** None when a runner before the tool would keep the option: npm hands over only what stands behind `--`. */
export function readerOfOptions(line: readonly string[]): OptionsReader | undefined {
  const read = readTool(line);
  if (!read) return undefined;
  const keeps = line.slice(0, read.program).some((word) => KEEP_OPTIONS.has(unversioned(word)));
  const handedOver = line.indexOf("--");
  if (keeps && handedOver < 0) return undefined;
  const file = read.tool.runsFiles ? read.targets[0] : undefined;
  const run = toolNamed(file);
  const [tool, program] = file && run ? [run, line.indexOf(file)] : [read.tool, read.program];
  return { tool, program, options: (keeps ? Math.max(program, handedOver) : program) + 1 };
}

/** What was read of each line: every rule of the tools asks for the same one. */
const READINGS = new WeakMap<readonly string[], ToolReading | undefined>();

/** What a line of a tool of the table is; undefined when its program is none of them. */
export function readTool(line: readonly string[]): ToolReading | undefined {
  if (!READINGS.has(line)) READINGS.set(line, readingOf(line));
  return READINGS.get(line);
}

function readingOf(line: readonly string[]): ToolReading | undefined {
  const program = programOf(line);
  const tool = toolNamed(line[program]);
  if (!tool) return undefined;
  const walk = new Walk(tool, line, program + 1);
  const { slashed, targets } = walk;
  const stays = isStaying(tool, walk.said, line);
  return { tool, what: whatOf(tool, walk), stays, program, slashed, targets };
}
