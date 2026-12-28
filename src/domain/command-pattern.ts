import { ASSIGNS } from "./words.ts";

// How the built-in rules find a command in a line: pure strings, to be put together in one regular expression.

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
const RUNNERS = `(?:${BEFORE.join("|")})*`;
export const END = "(?=[ ;&|)]|$)";

/** The first command of what is read, when it is one of these programs, wherever it is installed. */
export const first = (names: string) => String.raw`${RUNNERS}(?:\S*/)?(?:${names})(?:@\S+)?${END}`;
/** One of these programs is what runs. */
export const program = (names: string) => `${START}${first(names)}`;
/**
 * One of these scripts of the repository is what runs. The name is the whole word: `lint` is neither `lint-prod-db` nor
 * a file of that name.
 */
export const script = (names: string) => `${START}${RUNNERS}(?:${names})${END}`;

const SHELL = String.raw`^(?:\S*sh -\w*c )?`;
/** What may lead to the folder of the one command of a line. */
export const MOVE = String.raw`(?:cd [^\s;&|]+(?: &&| ?;) )?`;
/** No other command follows: a redirection (`2>&1`, `&>`) starts none, and a pipe only takes what is written. */
const NO_OTHER = String.raw`(?=(?:[^;&|<>\n]|(?:[<>]|\|(?!\|))(?:&(?!>))?|&>)*$)`;
/**
 * This command holds the line, in a shell or not, after at most a `cd`. A rule that expects little asks for it: beside a
 * command that no rule knows, the line needs what that one needs.
 */
export const alone = (command: string) => `${SHELL}${MOVE}${NO_OTHER}(?:${command})`;

/** What starts a program from the folder of the line, and never a script of that name. */
const FROM_HERE = String.raw`(?:(?:npx|bunx|bun x|(?:yarn|pnpm) exec) |(?:\./)?node_modules/\.bin/)?`;
/** The same for a program whose price depends on what lies around it: only a line that starts it here is read. */
export const aloneHere = (name: string) => `${SHELL}${NO_OTHER}${FROM_HERE}${name}${END}`;
