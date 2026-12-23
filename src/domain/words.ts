/** A variable that a command is given: `A=1`, `A+=1`. */
export const ASSIGNS = String.raw`\w+\+?=`;
export const ASSIGNMENT = new RegExp(`^${ASSIGNS}`);

/** What the shell computes before the command sees it: a variable, the output of a command, a home. */
const COMPUTED = /[$`]|^~/;

/** The one home of "the shell computes this": a word that is, says nothing of what the command will read. */
export const isComputed = (word: string): boolean => COMPUTED.test(word);

/** The program of a word that names one, wherever it is installed. */
export function nameOf(program = ""): string {
  return program.slice(program.lastIndexOf("/") + 1);
}
