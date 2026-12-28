import { ALONE, alone, END, MOVE, program, script } from "./command-pattern.ts";
import { LIGHT } from "./machine.ts";
import { QUICK_LINTERS, readsTextOnly } from "./quick-lint.ts";
import type { BuiltInRule, Rule } from "./rule.ts";

// GB measured on 17 Dec 2026: a typed eslint on named files 3.0, jest or vitest on one file 0.3 to 0.5, tsgo 2.5 to 4.0.
// On 28 Dec 2026: oxlint without types 0.1 to 0.2 on a repository of 6,230 files; biome 0.2 at most in 1,086 runs.
const QUICK = { timeout: 10 } as const;
const LONG = { cost: 4, timeout: 30 } as const;

const TEST_SCRIPT = script("test(?::\\S+)?");
/** The linters that may load the types of the program. */
const TYPED_LINTER = program("eslint|oxlint");
/** `biome`, and `oxlint` when nothing asks it for types. */
const QUICK_LINT = new RegExp(alone(program(QUICK_LINTERS.join("|"))));
/** How the name of a file of JavaScript or TypeScript ends. */
const CODE = String.raw`\.[cm]?[jt]sx?$`;

/**
 * Alone on its line, after at most a `cd`. `run` starts a command of its own, which keeps its own rule.
 */
const MENISK = new RegExp(String.raw`^${MOVE}(?=[^;&|]*$)(?:\S*/)?menisk(?: (?!run(?: |$))|$)`);

/** Options, and their values, may stand before the verb: `pnpm --filter app add eslint`. */
const CHANGES_DEPENDENCIES =
  /\b(npm|pnpm|yarn|bun)(@\S+)? (-\S+ ([^-\s]\S* )?)*(install|i|ci|add|update|up|upgrade|remove|rm|uninstall|dedupe|rebuild)( |$)/;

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
 * is not a lint, and is never skipped because it passed before. A light one holds its line alone (`ALONE`).
 * None keeps a pass: the key of a pass is what git holds, and only the person knows what else their check
 * reads (generated files, installed packages, tool versions), so only their own rules turn it on.
 */
export const DEFAULT_RULES: readonly BuiltInRule[] = [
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
    class: "quick lint",
    why: "it reads the text of the files and not their types, in seconds and little memory",
    match: QUICK_LINT,
    onlyWhen: (line, place) => readsTextOnly(line, place, QUICK_LINT),
    cost: LIGHT,
    ...QUICK,
    cached: false,
  },
  {
    class: "lint of named files",
    why: "a lint of named files takes seconds, and loads the program they belong to",
    match: new RegExp(TYPED_LINTER),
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
    match: new RegExp(alone(String.raw`bun (?:-\S+ )*test `)),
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
    match: new RegExp(`${TYPED_LINTER}|${script("lint")}`),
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
