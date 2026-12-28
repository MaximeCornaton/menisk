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
/** The name is the whole word: `lint` is neither `lint-prod-db` nor a file of that name. */
const COMMAND = `${START}(?:${BEFORE.join("|")})*`;
export const END = "(?=[ ;&|)]|$)";

/** One of these programs, wherever it is installed, is what runs. */
export const program = (names: string) =>
  String.raw`${COMMAND}(?:\S*/)?(?:${names})(?:@\S+)?${END}`;
/** One of these scripts of the repository is what runs. */
export const script = (names: string) => `${COMMAND}(?:${names})${END}`;

/** What may lead to the folder of the one command of a line. */
export const MOVE = String.raw`(?:cd \S+ (?:&& |; ))?`;
/** What a line holds when no other command follows: a redirection (`2>&1`) starts none. */
const NO_OTHER = String.raw`(?:[^;&|\n]|[<>]&|&>|\|(?!\|))*$`;
/**
 * One command holds the line, in a shell or not, after at most a `cd`; what it writes may go through a pipe. A rule that
 * expects little asks for it: beside a command that no rule knows, the line needs what that one needs.
 */
export const ALONE = String.raw`^(?=(?:\S*sh -\w*c )?${MOVE}${NO_OTHER})`;
/** One of these commands is what the line runs, and all it runs. */
export const alone = (commands: string) => `${ALONE}(?:.*?(?:${commands}))`;
