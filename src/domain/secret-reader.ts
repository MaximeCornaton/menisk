/**
 * The one reader of the secrets of a line. A secret is the value of a name: the words, joined by a character that no
 * argument of a process can hold, are read once from left to right as NAME, SEPARATOR, VALUE, and a value is taken
 * when the name says so. The user part of an address is the one other form. No quote is tracked from one name to the
 * next, and in doubt the reader takes more.
 */
import { textsForShell } from "./command-line.ts";
import { isHiddenName, takesNextValue, writtenAsHeader } from "./secret-name.ts";
import { WRAPPER_WORDS } from "./wrappers.ts";

/** Between two words: the next word is then one more separator, and no value goes past it. */
const NEXT_WORD = "\0";

// No pattern below repeats a group: on a long such repetition the engine of Bun gives up and answers no match, which
// would leave a secret in clear. `run` repeats single pieces instead.

/** Spaces and line breaks, or a backslash and a line break, which the shell removes. */
const BLANK = /[ \t\r\n]+|\\\r?\n/y;
/** The next name, or the start of the authority of an address. */
const NAME_OR_ADDRESS = /:\/\/|[A-Za-z0-9_.-]+/g;
const ADDRESS = "://";
/** The quote that may close right after a name, with the backslashes that belong to it. */
const CLOSING_QUOTE = /\\*["']/y;
/** `=` or `+=`. */
const EQUALS = /\+?=/y;
/** A colon that does not start the authority of an address. */
const BARE_COLON = /:(?!\/\/)/y;

/** The match of a sticky pattern at this place of the text. */
function matchAt(pattern: RegExp, text: string, at: number): string | undefined {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0];
}

/** Where a sticky pattern that matches at this place ends; undefined when it does not match. */
function endAt(pattern: RegExp, text: string, at: number): number | undefined {
  const match = matchAt(pattern, text, at);
  return match === undefined ? undefined : at + match.length;
}

/** Where the pieces that follow each other from this place end. A piece is never empty. */
function run(piece: RegExp, text: string, at: number): number {
  let to = at;
  for (let end = endAt(piece, text, to); end !== undefined; end = endAt(piece, text, to)) to = end;
  return to;
}

/** `=` with a space on both sides, as in `token = "v"`. */
function spacedEquals(text: string, at: number): number | undefined {
  const sign = run(BLANK, text, at);
  const after = sign === at ? undefined : endAt(EQUALS, text, sign);
  if (after === undefined) return undefined;
  const to = run(BLANK, text, after);
  return to === after ? undefined : to;
}

/** A colon that a space or a quote follows. */
function colonThenSpaceOrQuote(text: string, at: number): number | undefined {
  if (text[at] !== ":") return undefined;
  const to = run(BLANK, text, at + 1);
  return to > at + 1 || matchAt(CLOSING_QUOTE, text, to) !== undefined ? to : undefined;
}

/** A space, or the end of the word, after which the next word is the value. */
function gap(text: string, at: number): number | undefined {
  const to = run(BLANK, text, at);
  if (text[to] === NEXT_WORD) return to + NEXT_WORD.length;
  return to > at ? to : undefined;
}

interface Name {
  run: string;
  from: number;
  /** A quote closes right after it. */
  closed: boolean;
}

interface Separator {
  gives: "assignment" | "colon" | "gap";
  /** Where the value starts when this separator stands at `at`. */
  read: (text: string, at: number) => number | undefined;
  /** The names it follows; every name when left out. */
  after?: (name: Name) => boolean;
}

/** What may stand between a name and its value, tried in this order. */
const SEPARATORS: readonly Separator[] = [
  { gives: "assignment", read: (text, at) => endAt(EQUALS, text, at) },
  { gives: "assignment", read: spacedEquals },
  { gives: "colon", read: colonThenSpaceOrQuote },
  {
    gives: "colon",
    read: (text, at) => endAt(BARE_COLON, text, at),
    after: ({ run, closed }) => closed || writtenAsHeader(run),
  },
  { gives: "gap", read: gap, after: ({ run }) => takesNextValue(run) },
];

/** Where a value that starts at `from` ends. */
type Ending = (text: string, from: number) => number;

const pieces =
  (piece: RegExp): Ending =>
  (text, from) =>
    run(piece, text, from);

const toEndOfWord = pieces(/[^\0]+/y);
/** The inside of a text in double quotes: an escape keeps a quote from closing it. */
const inDoubleQuotes = pieces(/[^"\\\0]+|\\[^\0]?/y);
/** What a word of a shell is made of, besides a text in double quotes. */
const SHELL_PIECE = /[^ \t\r\n'"\\\0]+|'[^'\0]*'?|\\[^\0]?/y;

/** One word of a shell: quoted pieces and escapes joined, up to a space that is not quoted or to the end of the word. */
function shellWord(text: string, from: number): number {
  let to = from;
  for (;;) {
    if (text[to] === '"') {
      const close = inDoubleQuotes(text, to + 1);
      to = text[close] === '"' ? close + 1 : close;
    } else {
      const end = endAt(SHELL_PIECE, text, to);
      if (end === undefined) return to;
      to = end;
    }
  }
}

/**
 * A value up to the quote that encloses its name, by that quote: as it is written, and with its backslash (a text
 * quoted inside another). Without the closing quote, up to the end of the word.
 */
const UP_TO_QUOTE: ReadonlyMap<string, { plain: Ending; escaped: Ending }> = new Map([
  ["'", { plain: pieces(/[^'\0]+/y), escaped: pieces(/[^\\\0]+|\\(?!')/y) }],
  ['"', { plain: inDoubleQuotes, escaped: pieces(/[^\\\0]+|\\(?!")/y) }],
]);
/** The user and password of an address: up to the last `@` before its host ends. */
const USER_PART = /[^/?#\s"'\0]*@/y;
/** After a gap, an option of its own and no value. */
const LONG_OPTION = /--[A-Za-z]/y;

/** A stretch of the text. */
interface Span {
  from: number;
  to: number;
}

/** The word of the line in which a name stands. */
interface Word {
  start: number;
  forShell: () => boolean;
}

/** Where a value ends: the first rule that applies. */
function endingOf(
  text: string,
  name: Name,
  { gives }: Separator,
  from: number,
  word: Word,
): Ending {
  const quote = text[name.from - 1] ?? "";
  const enclosed = name.closed ? undefined : UP_TO_QUOTE.get(quote);
  if (enclosed) {
    const escaped = text[name.from - 2] === "\\";
    // A value that starts with this quote is a quoted piece of its own.
    if (!text.startsWith(escaped ? `\\${quote}` : quote, from))
      return escaped ? enclosed.escaped : enclosed.plain;
  }
  if (gives === "colon" || text[from - 1] === NEXT_WORD) return toEndOfWord;
  const startsTheWord = name.from === word.start || text.startsWith("--", word.start);
  if (gives === "assignment" && startsTheWord && !word.forShell()) return toEndOfWord;
  return shellWord;
}

/** The value of a name, when it has one and the name says it is hidden. */
function namedValue(
  text: string,
  name: Name,
  after: number,
  word: Word,
  given: ReadonlySet<string>,
): Span | undefined {
  for (const separator of SEPARATORS) {
    if (separator.after && !separator.after(name)) continue;
    const from = separator.read(text, after);
    if (from === undefined) continue;
    const { gives } = separator;
    if (!isHiddenName(name.run, gives === "assignment", given)) return undefined;
    if (gives === "gap" && matchAt(LONG_OPTION, text, from) !== undefined) return undefined;
    const to = endingOf(text, name, separator, from, word)(text, from);
    if (gives === "gap" && WRAPPER_WORDS.has(text.slice(from, to))) return undefined;
    return { from, to };
  }
  return undefined;
}

function userPartAt(text: string, from: number): Span | undefined {
  const user = matchAt(USER_PART, text, from);
  return user === undefined ? undefined : { from, to: from + user.length - 1 };
}

/** The secrets of the text of these words, in order and apart from each other. */
function secretsOf(text: string, words: readonly string[], given: ReadonlySet<string>): Span[] {
  const secrets: Span[] = [];
  let shellTexts: ReadonlySet<number> | undefined;
  let at = 0;
  let start = 0;
  const forShell = () => {
    shellTexts ??= textsForShell(words);
    return shellTexts.has(at);
  };
  let next = 0;
  for (;;) {
    NAME_OR_ADDRESS.lastIndex = next;
    const found = NAME_OR_ADDRESS.exec(text);
    if (!found) return secrets;
    const [run] = found;
    const from = found.index;
    next = from + run.length;
    let value: Span | undefined;
    if (run === ADDRESS) value = userPartAt(text, next);
    else {
      while (from > start + (words[at]?.length ?? 0)) {
        start += (words[at]?.length ?? 0) + NEXT_WORD.length;
        at++;
      }
      const quote = matchAt(CLOSING_QUOTE, text, next);
      const name = { run, from, closed: quote !== undefined };
      value = namedValue(text, name, next + (quote?.length ?? 0), { start, forShell }, given);
    }
    if (value && value.to > value.from) {
      secrets.push(value);
      next = value.to;
    }
  }
}

/**
 * The words with each secret replaced by what `standIn` gives for it, as many as they were; undefined when they hold
 * none. `given` names the variables that a wrapper gave the command.
 */
export function replaceSecrets(
  words: readonly string[],
  given: ReadonlySet<string>,
  standIn: (secret: string) => string,
): string[] | undefined {
  const text = words.join(NEXT_WORD);
  const secrets = secretsOf(text, words, given);
  if (secrets.length === 0) return undefined;
  let hidden = "";
  let kept = 0;
  for (const { from, to } of secrets) {
    hidden += text.slice(kept, from) + standIn(text.slice(from, to));
    kept = to;
  }
  return `${hidden}${text.slice(kept)}`.split(NEXT_WORD);
}
