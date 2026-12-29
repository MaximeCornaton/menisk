/**
 * The one reader of the words of a tool of `tools.ts`. It names no tool: what differs between two of them is their data
 * (`tests/domain/tools.test.ts`). Pure, and it reads a line a few times over at most, never once more for each word.
 */
import { HEAVY_CLASSES, type HeavyClass, JS, TOOLS, type Tool } from "./tools.ts";
import { nameOf } from "./words.ts";

/** What one word of a line of a tool is to it. */
export interface ReadWord {
  /** What the kind of the line keeps of it: null for a value that filters, `name=` for one written with its option. */
  kind: string | null;
  /** It is or holds a value that is a text for the tool: no line for a shell and no program, whatever it holds. */
  text: boolean;
  /** It starts with a slash and is an option. */
  slashed: boolean;
}

export interface ToolReading {
  tool: Tool;
  /** A heavy class; `general`, for the expressions to say; else a question, or nothing heavy (`quiet`). */
  what: HeavyClass | "question" | "quiet" | "general";
  /** It would not end by itself. */
  stays: boolean;
  /** The index of the program in the words, past the runners of JavaScript. */
  program: number;
  /** One for each word of the line, in order. */
  words: readonly ReadWord[];
  /** The words that may name what runs; none when one of them may be the value of an option instead. */
  targets: readonly string[];
}

const BY_PROGRAM: ReadonlyMap<string, Tool> = new Map(
  TOOLS.flatMap((tool) => tool.programs.map((program) => [program, tool] as const)),
);

/** The name of a program without the version it may be given, as in `webpack@5`. */
const unversioned = (word?: string) => nameOf(word).replace(/(?<=.)@.*$/, "");
const toolNamed = (word?: string): Tool | undefined => BY_PROGRAM.get(unversioned(word));

/** Whether a word names a program of the table. */
export const isTool = (word: string): boolean => toolNamed(word) !== undefined;

/** The runners of JavaScript, and what may stand between one and what it starts. */
const RUNNERS: ReadonlySet<string> = new Set(JS.runners);
const RUNNER_VERBS = new Set(["exec", "dlx", "x", "--"]);
const RUNNER_VALUED = new Set(["--filter", "-F", "--package", "-p", "-w", "--workspace"]);

/** The index of the tool a line runs: past the runners, when what stands after one is a tool. */
function programOf(words: readonly string[]): number {
  let program = 0;
  let at = 0;
  while (RUNNERS.has(unversioned(words[at]))) {
    at++;
    for (;;) {
      const word = words[at] ?? "";
      if (RUNNER_VALUED.has(word)) at += 2;
      else if (RUNNER_VERBS.has(word) || word.startsWith("-")) at++;
      else break;
    }
    if (!isTool(words[at] ?? "")) break;
    program = at;
  }
  return program;
}

interface Option {
  name: string;
  /** The value written with it: after `=`, or glued to its letter as in `-kname`. */
  value?: string;
}

/** An option of the line, and a word that is a task: what questions and things that stay are looked for in. */
type Said = { option: Option } | { verb: string };

const takesValue = (tool: Tool, name: string): boolean =>
  [tool.valued, tool.filters, tool.texts, tool.targetOptions].some((list) => list?.includes(name));

const isText = (tool: Tool, name: string): boolean =>
  [tool.filters, tool.texts].some((list) => list?.includes(name));

function optionOf(tool: Tool, word: string): Option {
  const equals = word.indexOf("=");
  if (equals >= 0) return { name: word.slice(0, equals), value: word.slice(equals + 1) };
  const letter = word.slice(0, 2);
  const glued =
    word.length > 2 && word[1] !== "-" && takesValue(tool, letter) && !takesValue(tool, word);
  return glued ? { name: letter, value: word.slice(2) } : { name: word };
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

/** A word that gives a variable, or a number as the value of `-j`: neither is a task. */
const NO_TASK = /=|^\d+\w?$/;

/** Reads the words that follow the program, once each: what every question on the line is answered from. */
class Walk {
  readonly words: ReadWord[];
  readonly said: Said[] = [];
  /** The classes its words named. */
  readonly classes = new Set<HeavyClass>();
  /** What its target options were given. */
  readonly chosen: string[] = [];
  readonly targets: string[] = [];
  hasTask = false;
  /** The option whose value the next word is. */
  #owed: string | undefined;
  /** The last option may take a value, as far as the table knows. */
  #unsure = false;
  #doubtful = false;
  #choosing = false;
  #filtering = false;
  /** Past `--`, where no word is a task any more. */
  #ended = false;

  constructor(
    private readonly tool: Tool,
    line: readonly string[],
    from: number,
  ) {
    this.words = line.slice(0, from).map((word) => ({ kind: word, text: false, slashed: false }));
    for (const word of line.slice(from)) this.words.push(this.#read(word));
    if (this.#doubtful) this.targets.length = 0;
  }

  #read(word: string): ReadWord {
    const read = { kind: word, text: false, slashed: false };
    const owed = this.#owed;
    if (owed !== undefined) {
      this.#owed = undefined;
      if (this.tool.targetOptions?.includes(owed)) this.#choose(word);
      const filtered = this.tool.filters?.includes(owed);
      return { ...read, kind: filtered ? null : word, text: isText(this.tool, owed) };
    }
    if (word === "--") {
      this.#ended = true;
      this.#choosing = false;
      return read;
    }
    const slashed = this.tool.slashOption?.test(word) === true;
    if (slashed || word.startsWith("-") || word.startsWith("+"))
      return { ...this.#option(word), slashed };
    return this.#positional(word);
  }

  /** Takes the targets that a word names, several of them after commas. */
  #choose(word: string): void {
    for (const target of word.split(",")) this.chosen.push(target);
  }

  #option(word: string): ReadWord {
    const { tool } = this;
    const option = optionOf(tool, word);
    const { name, value } = option;
    this.said.push({ option });
    const targets = tool.targetOptions?.includes(name) === true;
    this.#choosing = targets;
    const owes = value === undefined && takesValue(tool, name);
    this.#owed = owes ? name : undefined;
    this.#unsure = value === undefined && !owes && tool.flags?.includes(name) !== true;
    if (targets && value !== undefined) this.#choose(value);
    // An option that is heavy is one of the tool's own only before its first task.
    const found = this.hasTask ? undefined : classOfTask(tool, word);
    if (found) this.classes.add(found);
    const filtered = value !== undefined && tool.filters?.includes(name);
    return {
      kind: filtered ? `${name}=` : word,
      text: value !== undefined && isText(tool, name),
      slashed: false,
    };
  }

  #positional(word: string): ReadWord {
    const { tool } = this;
    const unsure = this.#unsure;
    this.#unsure = false;
    this.#doubtful ||= unsure;
    const read = { kind: word, text: false, slashed: false };
    if (this.#choosing) {
      this.chosen.push(word);
      return read;
    }
    this.targets.push(word);
    const open = !this.#ended && (!this.hasTask || tool.every === true);
    if (open && !NO_TASK.test(word)) {
      const found = classOfTask(tool, word);
      if (found) this.classes.add(found);
      this.#filtering ||= !this.hasTask && tool.filterArgs?.includes(word) === true;
      this.hasTask = true;
      this.said.push({ verb: word });
      return read;
    }
    return this.#filtering && !unsure ? { ...read, kind: null } : read;
  }
}

/** The letters written together in one word of options, as options of their own, up to one that takes a value. */
function lettersOf(tool: Tool, name: string): string[] {
  if (!tool.clusters || !/^-[A-Za-z]{2}/.test(name)) return [name];
  const letters: string[] = [];
  for (const letter of name.slice(1)) {
    letters.push(`-${letter}`);
    if (takesValue(tool, `-${letter}`)) break;
  }
  return letters;
}

/** Whether a list of the table, options and tasks, holds what was said. */
function names(tool: Tool, list: readonly string[], said: Said): boolean {
  if ("option" in said) return lettersOf(tool, said.option.name).some((one) => list.includes(one));
  return list.includes(said.verb) || list.includes(tool.task?.(said.verb) ?? said.verb);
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

/** Whether what the table says of a line is a heavy class. */
export const isHeavy = (what: ToolReading["what"]): what is HeavyClass =>
  HEAVY_CLASSES.some((heavyClass) => heavyClass === what);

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

/** What a line of a tool of the table is; undefined when its program is none of them. */
export function readTool(line: readonly string[]): ToolReading | undefined {
  const program = programOf(line);
  const tool = toolNamed(line[program]);
  if (!tool) return undefined;
  const walk = new Walk(tool, line, program + 1);
  return {
    tool,
    what: whatOf(tool, walk),
    stays: isStaying(tool, walk.said, line),
    program,
    words: walk.words,
    targets: walk.targets,
  };
}

/**
 * The words of the kind of a line that the table finds heavy: all of them, but the values that filter by name. So a
 * path, a package or a target stays, and a run is never of the kind of a wider one. Undefined for any other line, such
 * as `node -e` with its script.
 */
export function kindOf(line: readonly string[]): readonly (string | null)[] | undefined {
  const reading = readTool(line);
  return reading && isHeavy(reading.what) ? reading.words.map(({ kind }) => kind) : undefined;
}
