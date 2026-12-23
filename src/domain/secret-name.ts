/**
 * The names that say their value is a secret. A run of the characters of a name (`[A-Za-z0-9_.-]`) may stand for two
 * names: itself, and for a short option with something glued to it (`-Dpassword`, `-eTOKEN`, `-HX-Api-Key`), what
 * follows its letter.
 */

/** What says a secret anywhere in a name, in any case. `author` does not, and `pass` only as a whole part of a name. */
const SAYS_SECRET =
  /token|secret|passw(?:or)?d|passphrase|pwd|credential|auth(?!or(?!i[sz]))|(?:api|private|access)[-_.]?key|(?<![a-z0-9])pass(?![a-z0-9])/i;
/** The name of a variable as the shell writes one: any value it is given with `=` may be a secret. */
const VARIABLE_IN_CAPITALS = /^[A-Z_][A-Z0-9_]*$/;
/** How HTTP writes the name of a header. */
const CAPITAL_FIRST = /^[A-Z]/;
/** The header that holds a secret however it is written. */
const AUTHORIZATION = /authori[sz]ation$/i;
const SHORT_OPTION_GLUED = /^-[A-Za-z0-9]./;
/** The dash and the letter of a short option. */
const SHORT_OPTION = 2;

const gluedTo = (run: string): string | undefined =>
  SHORT_OPTION_GLUED.test(run) ? run.slice(SHORT_OPTION) : undefined;

function readingsOf(run: string): readonly string[] {
  const glued = gluedTo(run);
  return glued === undefined ? [run] : [run, glued];
}

/**
 * Whether the value a name is given is hidden. `assigns` says that `=` or `+=` gives it: a variable in capitals then
 * hides its value, and so does one of `given`, the variables that a wrapper gave the command.
 */
export function isHiddenName(run: string, assigns: boolean, given: ReadonlySet<string>): boolean {
  return readingsOf(run).some(
    (name) =>
      SAYS_SECRET.test(name) || (assigns && (VARIABLE_IN_CAPITALS.test(name) || given.has(name))),
  );
}

/** Whether a name is written as a header is: a colon right after it then gives it a value. */
export function writtenAsHeader(run: string): boolean {
  return readingsOf(run).some((name) => CAPITAL_FIRST.test(name) || AUTHORIZATION.test(name));
}

/** Whether what follows a name, after a space or in the next word, is its value: an option, and no glued variable. */
export function takesNextValue(run: string): boolean {
  return run.startsWith("-") && !VARIABLE_IN_CAPITALS.test(gluedTo(run) ?? "");
}
