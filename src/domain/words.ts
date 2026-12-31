/** What stands between the name of a variable and its value, then a variable a command is given: `A=1`, `A+=1`. */
export const GIVES = String.raw`\+?=`;
export const ASSIGNS = String.raw`\w+${GIVES}`;
export const ASSIGNMENT = new RegExp(`^${ASSIGNS}`);
const AFTER_THE_VARIABLE = new RegExp(`${GIVES}.*$`, "s");

/** The variable that an assignment gives: `A` of `A=1` and of `A+=1`. */
export const variableOf = (assignment: string): string =>
  assignment.replace(AFTER_THE_VARIABLE, "");

/** The variable a word gives, when a shell would read the word as an assignment and not as a program. */
export const givenBy = (word: string): string | undefined =>
  ASSIGNMENT.test(word) ? variableOf(word) : undefined;

/** What the shell computes before the command sees it: a variable, the output of a command, a home. */
const COMPUTED = /[$`]|^~/;

/** The one home of "the shell computes this": a word that is, says nothing of what the command will read. */
export const isComputed = (word: string): boolean => COMPUTED.test(word);

/** The program of a word that names one, wherever it is installed. */
export function nameOf(program = ""): string {
  return program.slice(program.lastIndexOf("/") + 1);
}

/** The signs that end a command of a shell line. */
export const SEPARATORS = ";&|";

const SPACE = /\s/;

/** The one home of "a word holding a space is a line for a shell": the shell splits it, and Menisk does not. */
export const isShellLine = (word: string): boolean => SPACE.test(word);

/** One word for a shell, whatever it holds: a space, a quote, a sign. */
export const quoted = (word: string): string => `'${word.replaceAll("'", "'\\''")}'`;
