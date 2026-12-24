/**
 * What the name before a value says of it. A run of the characters of a name (`[A-Za-z0-9_.-]`) may stand for two
 * names: itself, and for a short option with something glued to it (`-Dpassword`, `-eTOKEN`, `-HX-Api-Key`), what
 * follows its letter.
 */

/** What says a secret anywhere in a name, in any case. `author` does not, and `pass` only as a last part set apart. */
const SAYS_SECRET =
  /token|secret|passw(?:or)?d|passphrase|pwd|credential|auth(?!or(?!i[sz]))|(?:api|private|access)[-_.]?key|(?<![a-z0-9])pass$/i;
/** `pass` as the last part of a name set apart by the case of its letters: `dbPass`. */
const ENDS_IN_A_PASS_WORD = /Pass$/;
/** The name of a variable as the shell writes one: any value it is given may be a secret. */
const VARIABLE_IN_CAPITALS = /^[A-Z_][A-Z0-9_]*$/;
/** How HTTP writes the name of a header. */
const CAPITAL_FIRST = /^[A-Z]/;
/** The header that holds a secret however it is written. */
const AUTHORIZATION = /authori[sz]ation$/i;
const SHORT_OPTION_GLUED = /^-[A-Za-z0-9]./;
/** The dash and the letter of a short option. */
const SHORT_OPTION = 2;

function readingsOf(run: string): readonly string[] {
  return SHORT_OPTION_GLUED.test(run) ? [run, run.slice(SHORT_OPTION)] : [run];
}

export const saysSecret = (run: string): boolean =>
  readingsOf(run).some((name) => SAYS_SECRET.test(name) || ENDS_IN_A_PASS_WORD.test(name));

/** Whether a variable may hold a secret though its name says none: in capitals, or one of `given` by a wrapper. */
export const mayHoldSecret = (run: string, given: ReadonlySet<string>): boolean =>
  readingsOf(run).some((name) => VARIABLE_IN_CAPITALS.test(name) || given.has(name));

/** Whether a name is written as a header is: a colon right after it then gives it a value. */
export const writtenAsHeader = (run: string): boolean =>
  readingsOf(run).some((name) => CAPITAL_FIRST.test(name) || AUTHORIZATION.test(name));
