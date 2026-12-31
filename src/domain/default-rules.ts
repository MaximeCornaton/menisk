import { LIGHT } from "./machine.ts";
import { MENISK } from "./project.ts";
import { QUEUE_VERB } from "./queued-form.ts";
import type { Pattern, Rule } from "./rule.ts";
import { JOINED, readTool, type ToolReading } from "./tool-reading.ts";
import { HEAVY_CLASSES, type HeavyClass, JS, TOOLS, type Tool } from "./tools.ts";
import { ASSIGNS, SEPARATORS } from "./words.ts";

// GB measured on 17 Dec 2026: a typed eslint on named files 3.0, jest or vitest on one file 0.3 to 0.5, tsgo 2.5 to 4.0.
const QUICK = { timeout: 10 } as const;
const LONG = { cost: 4, timeout: 30 } as const;

/** A command no rule describes. */
export const ANY_COMMAND: Rule = {
  class: "other",
  why: "nothing is known of this command",
  match: /^/,
  ...LONG,
  cached: false,
};

/** Whether a rule is the one of a command no rule describes, whose cost is a precaution until it is measured. */
export const describesNothing = ({ class: name }: Pick<Rule, "class">): boolean =>
  name === ANY_COMMAND.class;

/** What each heavy class is, whether an expression or the table of the tools says a line is of it. */
const HEAVY: { readonly [Name in HeavyClass]: Omit<Rule, "match"> & { class: Name } } = {
  tests: { class: "tests", why: "a test run starts several workers", ...LONG, cached: false },
  build: { class: "build", why: "a build loads a whole program in memory", ...LONG, cached: false },
  compile: {
    class: "compile",
    why: "a compile loads a whole program in memory, and writes files",
    ...LONG,
    cached: false,
  },
  "type-check": {
    class: "type-check",
    why: "a type-check loads a whole program in memory",
    ...LONG,
    cached: false,
  },
  lint: {
    class: "lint",
    why: "a lint of a whole folder may load the whole program",
    ...LONG,
    cached: false,
  },
};
const QUESTION = {
  class: "question",
  why: "it loads no program of the repository and runs no test",
  cost: LIGHT,
  ...QUICK,
  cached: false,
} as const;
const NAMED_TESTS = {
  class: "tests of named files",
  why: "a test run on named files takes seconds and little memory",
  cost: LIGHT,
  ...QUICK,
  cached: false,
} as const;

/**
 * A pattern that asks the reader of the tools, which reads the words themselves. It tells the files the line may run, so
 * no other reader looks for them.
 */
const toolPattern = (is: (reading: ToolReading) => boolean): Pattern => ({
  source: TOOLS.flatMap(({ programs }) => programs).join(" "),
  exec(_line, command) {
    const reading = readTool(command);
    return reading && is(reading) ? { index: 0, 0: "", targets: reading.targets } : null;
  },
});
const toolSays = (what: ToolReading["what"]) => toolPattern((reading) => reading.what === what);

/**
 * The rules of the heavy lines of these tools, one for each class and each figure that one of them has: its own, or that
 * of its class, until the line is measured.
 */
function heavyRules(tools: readonly Tool[]): Rule[] {
  const figures = new Map(tools.map(({ programs, cost = LONG.cost }) => [programs, cost]));
  return HEAVY_CLASSES.flatMap((name) =>
    [...new Set(figures.values())].map((cost) => ({
      ...HEAVY[name],
      cost,
      match: toolPattern(({ tool, what }) => what === name && figures.get(tool.programs) === cost),
    })),
  );
}

/*
 * A rule is tried from every place of a line, so no try may read on past a place where another starts: what stands
 * there is read from that place, and only from there, and a line costs its length (`tests/domain/line-cost.test.ts`).
 */

/** The option before which a shell stands, and after which it is given a line of its own. */
const SHELL_OPTION = String.raw`-\w*c `;
/** Where a command starts: the line, or what a shell runs next. */
const START = `(?:^|[${SEPARATORS}] |sh ${SHELL_OPTION})`;
/** A word after which no command starts: it ends none, and is not a shell before a line of its own. */
const OPEN_WORD = String.raw`(?!\S*sh ${SHELL_OPTION})\S*[^\s${SEPARATORS}]`;
/**
 * What may stand before the name of a command: variables, runners and their options. No command starts after one. Which
 * words are a value of a runner is not told here: a rule reads the line as `asRulesRead` writes it, the value inside its
 * option.
 */
const BEFORE = [
  `${ASSIGNS}(?:${OPEN_WORD})? `,
  `(?:${[...JS.runners, ...JS.runVerbs].join("|")})(?:@${OPEN_WORD})? `,
  `-${OPEN_WORD} `,
];
/** The name is the whole word: `lint` is neither `lint-prod-db` nor a file of that name. */
const COMMAND = `${START}(?:${BEFORE.join("|")})*`;
const END = `(?=[ ${SEPARATORS})]|$)`;

/**
 * The version a name may be given: `@` and what follows it, up to a next `name` with a version of its own, which is
 * tried from there. Such a name stands after a `before` character, and `run` is any character that is none. A long
 * version is so one repetition of a class, on which the engine does not give up as it does on one of a group.
 */
const version = (name: string, before: string, run: string) => {
  const next = String.raw`${before}(?:${name})@\S`;
  return String.raw`(?:@(?!${next})\S${run}*(?:(?!${next})${before}${run}*)*)?`;
};
/** The word of one of these programs, wherever it is installed. */
const named = (names: string) =>
  String.raw`(?:\S*/)?(?:${names})${version(names, "/", String.raw`[^\s/]`)}${END}`;
/** One of these programs is what runs. */
const program = (names: string) => `${COMMAND}${named(names)}`;
/** One of these scripts of the repository is what runs. */
const script = (names: string) => `${COMMAND}(?:${names})${END}`;
/**
 * `rest` anywhere after the first of these programs that a line runs. That one is found once, with the fewest words
 * before it: a lookahead is never read again, so what follows is not read once more from each of the next ones.
 */
const afterFirst = (names: string, rest: string) =>
  String.raw`(?:^|[\n\r\u2028\u2029])(?=(?<first>.*?${COMMAND}?${named(names)}))\k<first>.*${rest}`;
/** The programs of the table that the expressions name, as alternatives of one. */
const TYPE_CHECKERS = JS.typeCheckers.join("|");
const LINTERS = JS.linters.join("|");
const UNIT_RUNNERS = `${JS.vitest}|${JS.jest}`;
const TEST_RUNNERS = `${UNIT_RUNNERS}|${JS.playwright}`;
const TEST_SCRIPT = script("test(?::\\S+)?");

/** What may lead to the folder of the one command of a line. */
const MOVE = String.raw`(?:cd [^\s${SEPARATORS}]+(?: &&| ?;) )?`;
/** No command follows: a redirection (`2>&1`, `&>`) starts none. What reads a pipe is let be, as it is most often `tail`. */
const NO_OTHER = String.raw`(?:[^${SEPARATORS}<>\n]|(?:[<>]|\|(?!\|))(?:&(?!>))?|&>)*$`;
/**
 * The line holds one command, in a shell or not, after at most a `cd`. Each rule that expects little asks for it, or for
 * no shell at all (`onlyFiles`): beside a command that no rule knows, the line needs what that one needs.
 */
const ALONE = String.raw`^(?=(?:\S*sh ${SHELL_OPTION})?${MOVE}${NO_OTHER})`;

/** With no pipe either. `run` starts a command of its own, which keeps its own rule. */
const OWN_COMMAND = new RegExp(
  String.raw`${ALONE}(?=[^|]*$)${MOVE}(?:\S*/)?${MENISK}(?: (?!${QUEUE_VERB}(?: |$))|$)`,
);

const MANAGER_NAMES = "npm|pnpm|yarn|bun";
/** A manager as the word that options follow, with the version it may be given. */
const MANAGER = String.raw`\b(?:${MANAGER_NAMES})${version(MANAGER_NAMES, String.raw`[^\w\s]`, String.raw`\w`)} `;
/** No options of a manager start in this word: what follows such a word is read from there. */
const READ_HERE = String.raw`(?!\S*${MANAGER}-)`;
/** A word that stands before what a runner starts, and is so the value of no option. */
const RUN_VERB = `(?:${JS.runVerbs.join("|")}) `;
/** An option that holds its value, or one that the next word may be the value of. */
const OPTION = String.raw`${READ_HERE}-[^\s=${JOINED}]*(?:[=${JOINED}]\S* | (?:${READ_HERE}(?!${RUN_VERB})[^-\s]\S* )?)`;
/** Options, and their values, may stand before the verb: `pnpm --filter app add eslint`. */
const CHANGES_DEPENDENCIES = new RegExp(
  `${MANAGER}(?:${OPTION})*(?:install|i|ci|add|update|up|upgrade|remove|rm|uninstall|dedupe|rebuild)( |$)`,
);

/** Loads no program of the repository and runs no test. */
const QUESTIONS = [
  `.* --(?:version|help|listTests|showConfig|print-config|clearCache)${END}`,
  `${program(TYPE_CHECKERS)} (?:-v|--init)${END}`,
  `${program(JS.vitest)} list${END}`,
  `${program(JS.playwright)} (?:install|show-report|codegen|screenshot)${END}`,
  String.raw`(?:corepack )?(?:npm|pnpm|yarn)(?:@\S+)? (?:-\S+ )*(?:ls|list)${END}`,
  `(?=.*${CHANGES_DEPENDENCIES.source}).* --dry-run${END}`,
];

/**
 * What any repository has. What writes files and the tests come before the checks: `pnpm add eslint`
 * is not a lint, and is never skipped because it passed before. None keeps a pass: the key of a pass is
 * what git holds, and only the person knows what else their check reads (generated files, installed
 * packages, tool versions), so only their own rules turn it on.
 */
export const DEFAULT_RULES: readonly Rule[] = [
  {
    class: "menisk",
    why: "a command of Menisk reads its own files and starts no other command",
    match: OWN_COMMAND,
    cost: LIGHT,
    ...QUICK,
    cached: false,
  },
  { ...QUESTION, match: new RegExp(`${ALONE}(?:${QUESTIONS.join("|")})`) },
  // The tools of the table, which no expression below speaks of: `go help build` is no build.
  { ...QUESTION, match: toolSays("question") },
  ...[...new Set(TOOLS.flatMap(({ named }) => (named ? [named] : [])))].map((named) => ({
    ...NAMED_TESTS,
    match: toolPattern(
      ({ tool, what, targets }) =>
        what === "tests" && tool.named === named && targets.every((target) => named.test(target)),
    ),
    onlyFiles: named,
  })),
  ...heavyRules(TOOLS),
  { ...ANY_COMMAND, match: toolSays("quiet") },
  {
    class: "lint of named files",
    why: "a lint of named files takes seconds, and loads the program they belong to",
    match: new RegExp(program(LINTERS)),
    onlyFiles: new RegExp(JS.code),
    cost: 3,
    ...QUICK,
    cached: false,
  },
  {
    class: "install",
    why: "an install writes thousands of files",
    match: CHANGES_DEPENDENCIES,
    ...LONG,
    cached: false,
  },
  {
    class: "bun test",
    why: "bun runs test files in one process, in seconds",
    // An option that ends with `bun` is left to the try that starts there. Past an option whose value was the next
    // word, bun runs the script `test`, and not its own runner.
    match: new RegExp(String.raw`${ALONE}.*bun (?:(?!\S*bun )-[^\s=${JOINED}]*(?:=\S*)? )*test `),
    cost: LIGHT,
    ...QUICK,
    cached: false,
  },
  {
    ...NAMED_TESTS,
    match: new RegExp(`${program(UNIT_RUNNERS)}|${TEST_SCRIPT}`),
    onlyFiles: JS.testFile,
  },
  { ...HEAVY.build, match: /(^|[ :])build($|[ :-])/ },
  {
    class: "biome",
    why: "biome takes seconds and little memory",
    match: new RegExp(`${ALONE}.*?${program(JS.biome)}`),
    cost: LIGHT,
    ...QUICK,
    cached: false,
  },
  { ...HEAVY.tests, match: new RegExp(`${program(TEST_RUNNERS)}|${TEST_SCRIPT}`) },
  {
    ...HEAVY["type-check"],
    match: new RegExp(
      `${afterFirst(TYPE_CHECKERS, ` --noEmit(?! false)${END}`)}|${script("type-?check")}`,
    ),
  },
  { ...HEAVY.compile, match: new RegExp(program(TYPE_CHECKERS)) },
  { ...HEAVY.lint, match: new RegExp(`${program(LINTERS)}|${script("lint")}`) },
];
