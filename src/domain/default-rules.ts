import { LIGHT } from "./machine.ts";
import type { Rule } from "./rule.ts";
import { ASSIGNS } from "./words.ts";

// GB measured on 17 Dec 2026: a typed eslint on named files 3.0, jest or vitest on one file 0.3 to 0.5, tsgo 2.5 to 4.0.
const QUICK = { timeout: 10 } as const;
const LONG = { cost: 4, timeout: 30 } as const;

/** Where a command starts: the line, or what a shell runs next. */
const START = String.raw`(?:^|[;&|] |sh -\w*c )`;
const TAKES_A_VALUE = "(?:--filter|-F|--package|-p) ";
/** What may stand before the name of a command: variables, runners and their options. */
const BEFORE = [
  String.raw`${ASSIGNS}\S* `,
  String.raw`(?:corepack|npm|npx|pnpm|yarn|bun|bunx|run|exec|dlx|x)(?:@\S+)? `,
  String.raw`${TAKES_A_VALUE}\S+ `,
  String.raw`(?!${TAKES_A_VALUE})-\S+ `,
];
/** The name is the whole word: `lint` is neither `lint-prod-db` nor a file of that name. */
const COMMAND = `${START}(?:${BEFORE.join("|")})*`;
const END = "(?=[ ;&|)]|$)";

/** One of these programs, wherever it is installed, is what runs. */
const program = (names: string) => String.raw`${COMMAND}(?:\S*/)?(?:${names})(?:@\S+)?${END}`;
/** One of these scripts of the repository is what runs. */
const script = (names: string) => `${COMMAND}(?:${names})${END}`;
const TEST_SCRIPT = script("test(?::\\S+)?");

/** How the name of a file of JavaScript or TypeScript ends. */
const CODE = String.raw`\.[cm]?[jt]sx?$`;

/** What may lead to the folder of the one command of a line. */
const MOVE = String.raw`(?:cd [^\s;&|]+(?: &&| ?;) )?`;
/** No command follows: a redirection (`2>&1`, `&>`) starts none. What reads a pipe is let be, as it is most often `tail`. */
const NO_OTHER = String.raw`(?:[^;&|<>\n]|(?:[<>]|\|(?!\|))(?:&(?!>))?|&>)*$`;
/**
 * The line holds one command, in a shell or not, after at most a `cd`. Each rule that expects little asks for it, or for
 * no shell at all (`onlyFiles`): beside a command that no rule knows, the line needs what that one needs.
 */
const ALONE = String.raw`^(?=(?:\S*sh -\w*c )?${MOVE}${NO_OTHER})`;

/** With no pipe either. `run` starts a command of its own, which keeps its own rule. */
const MENISK = new RegExp(
  String.raw`${ALONE}(?=[^|]*$)${MOVE}(?:\S*/)?menisk(?: (?!run(?: |$))|$)`,
);

/** A package manager as the word that options follow, with the version it may be given. */
const MANAGER = String.raw`\b(?:npm|pnpm|yarn|bun)(?:@\S+)? `;
/**
 * No options of a manager start in this word: what follows such a word is read from there, and only from there, so a
 * line is read once however many of its words are managers.
 */
const READ_HERE = String.raw`(?!\S*${MANAGER}-)`;
/** An option, then what may be its value. */
const OPTION = String.raw`${READ_HERE}-\S+ (?:${READ_HERE}[^-\s]\S* )?`;
/** Options, and their values, may stand before the verb: `pnpm --filter app add eslint`. */
const CHANGES_DEPENDENCIES = new RegExp(
  `${MANAGER}(?:${OPTION})*(?:install|i|ci|add|update|up|upgrade|remove|rm|uninstall|dedupe|rebuild)( |$)`,
);

/** Loads no program of the repository and runs no test. */
const QUESTIONS = [
  `.* --(?:version|help|listTests|showConfig|print-config|clearCache)${END}`,
  `${program("tsc|tsgo")} (?:-v|--init)${END}`,
  `${program("vitest")} list${END}`,
  `${program("playwright")} (?:install|show-report|codegen|screenshot)${END}`,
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
    match: MENISK,
    cost: LIGHT,
    ...QUICK,
    cached: false,
  },
  {
    class: "question",
    why: "it loads no program of the repository and runs no test",
    match: new RegExp(`${ALONE}(?:${QUESTIONS.join("|")})`),
    cost: LIGHT,
    ...QUICK,
    cached: false,
  },
  {
    class: "lint of named files",
    why: "a lint of named files takes seconds, and loads the program they belong to",
    match: new RegExp(program("eslint|oxlint")),
    onlyFiles: new RegExp(CODE),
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
    match: new RegExp(String.raw`${ALONE}.*bun (?:-\S+ )*test `),
    cost: LIGHT,
    ...QUICK,
    cached: false,
  },
  {
    class: "tests of named files",
    why: "a test run on named files takes seconds and little memory",
    match: new RegExp(`${program("vitest|jest")}|${TEST_SCRIPT}`),
    onlyFiles: new RegExp(String.raw`\.(?:test|spec)${CODE}`),
    cost: LIGHT,
    ...QUICK,
    cached: false,
  },
  {
    class: "build",
    why: "a build loads a whole program in memory",
    match: /(^|[ :])build($|[ :-])/,
    ...LONG,
    cached: false,
  },
  {
    class: "biome",
    why: "biome takes seconds and little memory",
    match: new RegExp(`${ALONE}.*?${program("biome")}`),
    cost: LIGHT,
    ...QUICK,
    cached: false,
  },
  {
    class: "tests",
    why: "a test run starts several workers",
    match: new RegExp(`${program("vitest|jest|playwright")}|${TEST_SCRIPT}`),
    ...LONG,
    cached: false,
  },
  {
    class: "type-check",
    why: "a type-check loads a whole program in memory",
    match: new RegExp(`${program("tsc|tsgo")}.* --noEmit(?! false)${END}|${script("type-?check")}`),
    ...LONG,
    cached: false,
  },
  {
    class: "compile",
    why: "a compile loads a whole program in memory, and writes files",
    match: new RegExp(program("tsc|tsgo")),
    ...LONG,
    cached: false,
  },
  {
    class: "lint",
    why: "a lint of a whole folder may load the whole program",
    match: new RegExp(`${program("eslint|oxlint")}|${script("lint")}`),
    ...LONG,
    cached: false,
  },
];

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
