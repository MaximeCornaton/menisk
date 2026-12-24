/**
 * What the name before a value says of it. A run of the characters of a name (`[A-Za-z0-9_.-]`) may hold, behind a
 * dash and a letter, what is glued to a short option. The names a wrapper gives are known, and are looked for at the end
 * of such a run, however many letters stand before them (`-iSconn`). The options of the programs Menisk has no table
 * for are not: there what is glued is read after one letter (`-Dpassword`, `-eTOKEN`, `-HX-Api-Key`).
 */

/** What says a secret anywhere in a name, in any case. `author` does not, and `pass` only as a last part set apart. */
const SAYS_SECRET =
  /token|secret|passw(?:or)?d|passphrase|pwd|credential|auth(?!or(?!i[sz]))|(?:api|private|access)[-_.]?key|(?<![a-z0-9])pass$/i;
/** `pass` as the last part of a name set apart by the case of its letters: `dbPass`, `dbPASS`. */
const ENDS_IN_A_PASS_WORD = /(?:Pass|(?<=[a-z0-9])PASS)$/;
/** The name of a variable as the shell writes one: any value it is given may be a secret. */
const VARIABLE_IN_CAPITALS = /^[A-Z_][A-Z0-9_]*$/;
/** How HTTP writes the name of a header. */
const CAPITAL_FIRST = /^[A-Z]/;
/** The header that holds a secret however it is written. */
const AUTHORIZATION = /authori[sz]ation$/i;
const SHORT_OPTION_GLUED = /^-[A-Za-z0-9]./;
/** The dash and one letter. */
const SHORT_OPTION = 2;

function readingsOf(run: string): readonly string[] {
  return SHORT_OPTION_GLUED.test(run) ? [run, run.slice(SHORT_OPTION)] : [run];
}

export const saysSecret = (run: string): boolean =>
  readingsOf(run).some((name) => SAYS_SECRET.test(name) || ENDS_IN_A_PASS_WORD.test(name));

const isGiven = (run: string, given: ReadonlySet<string>): boolean =>
  given.has(run) || (SHORT_OPTION_GLUED.test(run) && [...given].some((name) => run.endsWith(name)));

/** Whether a variable may hold a secret though its name says none: in capitals, or one of `given` by a wrapper. */
export const mayHoldSecret = (run: string, given: ReadonlySet<string>): boolean =>
  isGiven(run, given) || readingsOf(run).some((name) => VARIABLE_IN_CAPITALS.test(name));

/** Whether a name is written as a header is: a colon right after it then gives it a value. */
export const writtenAsHeader = (run: string): boolean =>
  readingsOf(run).some((name) => CAPITAL_FIRST.test(name) || AUTHORIZATION.test(name));
