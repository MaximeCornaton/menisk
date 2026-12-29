/**
 * The one reader of the words of a tool of `tools.ts`. It names no tool: what differs between two of them is their data
 * (`tests/domain/tools.test.ts`). Pure, and it reads a line a few times over at most, never once more for each word.
 */
import { HEAVY_CLASSES, type HeavyClass, JS_RUNNERS, TOOLS, type Tool } from "./tools.ts";
import { nameOf } from "./words.ts";

export interface ToolReading {
  tool: Tool;
  /** A heavy class; `general`, for the expressions to say; else a question, or nothing heavy (`quiet`). */
  what: HeavyClass | "question" | "quiet" | "general";
  /** It would not end by itself. */
  stays: boolean;
  /** The index of the program in the words, past the runners of JavaScript. */
  program: number;
  /** The index after the word that told the class: what follows are its arguments. */
  end: number;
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
const RUNNERS: ReadonlySet<string> = new Set(JS_RUNNERS);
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

/** An option turned off: `--no-watch`, `--watch=false`, `--watch false`. */
const turnedOff = (option: string, word: string, next: string | undefined): boolean =>
  option.startsWith("--") &&
  (word === option.replace("--", "--no-") ||
    word === `${option}=false` ||
    (word === option && next === "false"));

/** A word of a list, alone or given a value after `=`. */
const isOneOf = (list: readonly string[], word: string): boolean => {
  const equals = word.indexOf("=");
  return list.includes(equals < 0 ? word : word.slice(0, equals));
};

/** The letters written together in one word of options, as options of their own, up to one that takes a value. */
function lettersOf(tool: Tool, word: string): string[] {
  if (!tool.clusters || !/^-[A-Za-z]{2}/.test(word)) return [word];
  const letters: string[] = [];
  for (const letter of word.slice(1)) {
    letters.push(`-${letter}`);
    if (tool.valued?.includes(`-${letter}`)) break;
  }
  return letters;
}

/** The class that a word names as a task of the tool: by itself, or as a variant of a heavy word. */
export function classOfTask(tool: Tool, word: string): HeavyClass | undefined {
  const name = tool.task?.(word) ?? word;
  const { variant, heavy = {} } = tool;
  return HEAVY_CLASSES.find((heavyClass) =>
    heavy[heavyClass]?.some(
      (known) =>
        name === known || (name.startsWith(known) && variant?.test(name.slice(known.length))),
    ),
  );
}

/** What the words after a program say of its tasks. */
interface Tasks {
  /** The classes its words named, each with the index after that word. */
  named: ReadonlyMap<HeavyClass, number>;
  /** Whether a word that is not an option stood where a task does. */
  hasTask: boolean;
  /** The verbs it was given. */
  verbs: readonly string[];
}

/** Reads the words after the program up to `--`: their options and their tasks. */
function tasksOf(tool: Tool, words: readonly string[], from: number): Tasks {
  const named = new Map<HeavyClass, number>();
  const verbs: string[] = [];
  let hasTask = false;
  let open = true;
  let listed = false;
  const take = (word: string, end: number) => {
    const found = classOfTask(tool, word);
    if (found && !named.has(found)) named.set(found, end);
    verbs.push(word);
  };
  for (let at = from; at < words.length && words[at] !== "--"; at++) {
    const word = words[at] ?? "";
    if (tool.taskOptions && isOneOf(tool.taskOptions, word)) {
      listed = true;
      for (const task of word.split("=")[1]?.split(",") ?? []) take(task, at + 1);
    } else if (word.startsWith("-") || word.startsWith("+")) {
      listed = false;
      // An option that is heavy is one of the tool's own only before its first task.
      if (!hasTask) {
        const found = classOfTask(tool, word);
        if (found && !named.has(found)) named.set(found, at + 1);
      }
      if (tool.valued?.includes(word)) at++;
      // A word with a `=` gives a variable, and a number is the value of an option such as `-j`: neither is a task.
    } else if (!word.includes("=") && !/^\d+\w?$/.test(word)) {
      if (!hasTask && tool.through?.includes(word)) continue;
      if (listed) for (const task of word.split(",")) take(task, at + 1);
      else if (open) take(word, at + 1);
      hasTask = true;
      open = tool.every === true;
    }
  }
  return { named, hasTask, verbs };
}

function isStaying(tool: Tool, words: readonly string[], verbs: readonly string[]): boolean {
  const options = tool.stays ?? [];
  let off = false;
  let on = false;
  for (const [at, word] of words.entries()) {
    if (options.some((option) => turnedOff(option, word, words[at + 1]))) off = true;
    else if (isOneOf(options, word)) on = true;
  }
  return on || (!off && verbs.some((verb) => tool.watches?.includes(verb)));
}

/** Whether what the table says of a line is a heavy class. */
export const isHeavy = (what: ToolReading["what"]): what is HeavyClass =>
  HEAVY_CLASSES.some((heavyClass) => heavyClass === what);

/** What a line of a tool of the table is; undefined when its program is none of them. */
export function readTool(words: readonly string[]): ToolReading | undefined {
  const program = programOf(words);
  const tool = toolNamed(words[program]);
  if (!tool) return undefined;
  const given = words.slice(program + 1);
  const { named, hasTask, verbs } = tasksOf(tool, words, program + 1);
  const read = { tool, program, stays: isStaying(tool, given, verbs), end: program + 1 };
  const questions = tool.questions ?? [];
  if (given.some((word) => lettersOf(tool, word).some((one) => isOneOf(questions, one))))
    return { ...read, what: "question" };
  if (tool.general) return { ...read, what: "general" };
  const heavy = HEAVY_CLASSES.find((heavyClass) => named.has(heavyClass));
  if (heavy) return { ...read, what: heavy, end: named.get(heavy) ?? read.end };
  const bare = tool.bare && (!tool.heavy || !hasTask) ? tool.bare : undefined;
  return { ...read, what: bare ?? "quiet" };
}

/**
 * The words of the kind of a line that the table finds heavy: its tasks and its options, each argument and each value
 * of an option replaced by `null`, which no word is. An argument that means all of them stays, so a filtered run is
 * never of the kind of the whole. Undefined for any other line, such as `node -e` with its script.
 */
export function kindOf(words: readonly string[]): readonly (string | null)[] | undefined {
  const reading = readTool(words);
  if (!reading || !isHeavy(reading.what)) return undefined;
  const { tool, program } = reading;
  return words.map((word, at) => {
    if (at <= program || tool.whole?.test(word) || tool.through?.includes(word)) return word;
    if (word.startsWith("-") || word.startsWith("+")) return word.replace(/=.*$/s, "=");
    return classOfTask(tool, word) ? word : null;
  });
}
