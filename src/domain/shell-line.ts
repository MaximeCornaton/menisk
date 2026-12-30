import { COMMAND, type Options, optionsFrom } from "./options.ts";
import { ASSIGNMENT, isComputed } from "./words.ts";

/** One program started by a shell line. */
export interface SimpleCommand {
  /** The program and its arguments, as the shell splits them. What it computes is left as written. */
  words: readonly string[];
  /** Where it starts, undefined after a `cd` that cannot be told, as in `cd "$x"`. */
  folder: Folder;
  /** Where it stands in the line, `to` left out: its variables, the words of the shell and its redirections included. */
  from: number;
  to: number;
  /** Where each of its words starts in the line. */
  starts: readonly number[];
}

type Folder = string | undefined;

interface Word {
  text: string;
  from: number;
}

/** They stand before a command, and are not one. */
const KEYWORDS = new Set(["if", "then", "elif", "else", "while", "until", "do", "!", "{"]);
/**
 * Words of the shell that start a command, with the options of its own each takes before it: what runs before them
 * cannot start them.
 */
const STARTERS: ReadonlyMap<string, Options> = new Map<string, Options>([
  ["exec", { flags: ["-c", "-l"], valued: ["-a"] }],
  ["command", COMMAND],
  ["time", { flags: ["-p"], valued: [] }],
]);
/** The one that runs a `cd` in one shell (bash) and not in another (zsh). */
const UNSURE_OF_CD = "command";
/**
 * What the shell parts a line into words by, outside of quotes: these and a new line, and nothing else. Any other
 * character is one of a word, a no-break space and a carriage return included.
 */
const BLANKS = " \t";
const SEPARATORS = ";&|";
const METACHARACTERS = `${SEPARATORS}<>()`;
const BLANK = new RegExp(`[${BLANKS}]`);
/** Each of these is read by the list: a word that stopped at another character would leave the reader where it is. */
const ENDS_WORD = new RegExp(`[${BLANKS}\n${METACHARACTERS}]`);
/** A digit that is a word of its own at the end of what was read, as the `2` of `2>`. */
const LONE_DIGIT = new RegExp(`(^|[${BLANKS}\n])\\d$`);
/**
 * How many `( )` and `${ }` may stand one in another: far more than anyone writes, and far fewer than the stack holds.
 * A deeper line cannot be read.
 */
const DEEPEST = 1000;
/**
 * The two readings of one rule: in a `${ }` that stands in double quotes, `'` is a character to zsh, as in
 * `"${x//'/_}"`, and opens a quote to bash, as in `"${x//'"'/y}"`. A line is read as zsh does, and one that cannot be
 * read so is read once more as bash does.
 */
type Shell = "zsh" | "bash";

/**
 * The commands of a line started in a folder, those inside `( )` and `$( )` included, without their variables and their
 * redirections. None when the line cannot be read: a quote, a parenthesis or a `${` without its end, or too many one in
 * another. The patterns of a `case` are read as parentheses without their start, so a line that holds one is most often
 * not read.
 */
export function simpleCommands(line: string, folder: string): SimpleCommand[] {
  return readAs("zsh", line, folder) ?? readAs("bash", line, folder) ?? [];
}

/** The commands of the line as this shell reads it, undefined when it cannot be read so. */
function readAs(shell: Shell, line: string, folder: string): SimpleCommand[] | undefined {
  const reader = new Reader(line, shell);
  try {
    reader.list(folder, undefined, true);
    return reader.found;
  } catch (error) {
    if (error instanceof Unreadable) return undefined;
    throw error;
  }
}

/**
 * Where a `((` of the line opens arithmetic: what closes its second `(` is followed at once by what closes the first,
 * as bash and zsh tell it from a group in a group. Parentheses are paired in one pass over the line, quotes not looked
 * at: a lone one in quotes inside the `((` leaves it read as commands, or not at all.
 */
function arithmeticIn(line: string): ReadonlySet<number> {
  const found = new Set<number>();
  const open: number[] = [];
  for (let at = 0; at < line.length; at++) {
    if (line[at] === "\\") at++;
    else if (line[at] === "(") open.push(at);
    else if (line[at] === ")") {
      const from = open.pop();
      if (from !== undefined && line[from - 1] === "(" && line[at + 1] === ")") found.add(from - 1);
    }
  }
  return found;
}

function folderAfter(folder: Folder, [to, ...others]: readonly string[]): Folder {
  if (!to || isComputed(to) || to.startsWith("-") || others.length > 0) return undefined;
  const from = to.startsWith("/") ? "/" : folder;
  return from === undefined ? undefined : pathAfter(from, to);
}

/**
 * The path as `cd` follows it, by its words: no `.`, no `..`, no empty part, so that one folder has one name. `from` is
 * such a path already, and only `to` is read.
 */
function pathAfter(from: string, to: string): string {
  let path = from === "/" ? "" : from;
  for (const part of to.split("/")) {
    if (part === "..") path = path.slice(0, path.lastIndexOf("/"));
    else if (part !== "" && part !== ".") path = `${path}/${part}`;
  }
  return path || "/";
}

/**
 * Where the command starts after a word of the shell at `at` and its options. Undefined when there is no such word, or
 * it has another option, as `command -v`: the line is then read as written.
 */
function afterStarter(words: readonly string[], at: number): number | undefined {
  const starter = STARTERS.get(words[at] ?? "");
  return starter && optionsFrom(words, at + 1, starter)?.at;
}

/** Where the command of these words starts, past its variables, its keywords and the words of the shell. */
export const commandStart = (words: readonly string[]): number => startOf(words).at;

/** Where the command starts, past what stands before it, and whether a `cd` there may not move the shell. */
function startOf(words: readonly string[]): { at: number; unsureOfCd: boolean } {
  let at = 0;
  let unsureOfCd = false;
  for (;;) {
    const word = words[at] ?? "";
    if (KEYWORDS.has(word) || ASSIGNMENT.test(word)) {
      at++;
      continue;
    }
    const after = afterStarter(words, at);
    if (after === undefined) return { at, unsureOfCd };
    unsureOfCd ||= word === UNSURE_OF_CD;
    at = after;
  }
}

class Unreadable extends Error {}

class Reader {
  readonly found: SimpleCommand[] = [];
  readonly #line: string;
  readonly #shell: Shell;
  #at = 0;
  #depth = 0;
  #arithmetics: ReadonlySet<number> | undefined;
  /** The ends of the heredocs whose text starts on the next line. */
  #heredocs: { end: string; indented: boolean }[] = [];

  constructor(line: string, shell: Shell) {
    this.#line = line;
    this.#shell = shell;
  }

  /**
   * Reads commands up to `end`. A `cd` inside parentheses holds until they close. When the list keeps none, as one of
   * values, its words are no commands: what they compute still is.
   */
  list(start: Folder, end: ")" | undefined, keeps: boolean): void {
    this.#descend();
    let words: Word[] = [];
    let started = false;
    let folder = start;
    let from = this.#at;
    const endCommand = () => {
      if (keeps) folder = this.#command(from, words, folder);
      words = [];
      started = false;
    };
    for (;;) {
      const next = this.#line[this.#at];
      if (next === end) {
        endCommand();
        this.#at++;
        this.#depth--;
        return;
      }
      if (next === undefined || next === ")") throw new Unreadable();
      if (this.#skip("\\\n")) continue;
      if (BLANK.test(next)) this.#at++;
      else if (next === "#") this.#until("\n");
      else if (next === "\n") {
        endCommand();
        this.#at++;
        this.#skipHeredocs();
        from = this.#at;
      } else if (next === "<" || next === ">" || this.#sees("&>")) {
        // The digit of `2>` was read as a word.
        if (LONE_DIGIT.test(this.#line.slice(Math.max(0, this.#at - 2), this.#at))) words.pop();
        this.#redirection(folder);
      } else if (SEPARATORS.includes(next)) {
        endCommand();
        from = ++this.#at;
      } else if (next === "(") {
        // After a word of a command, it is a function or a list of values.
        started ||= commandStart(words.map(({ text }) => text)) < words.length;
        // Words of the shell alone before a group that is a command are done with, and no word is looked at twice.
        if (!started) words = [];
        this.#parenthesis(folder, keeps && !started);
      } else {
        const start = this.#at;
        words.push(this.#word(folder));
        // A character that neither the list nor a word takes would hold the reader for ever.
        if (this.#at === start) throw new Unreadable();
      }
    }
  }

  /** Keeps a command, and tells the folder of the next one. */
  #command(from: number, words: readonly Word[], folder: Folder): Folder {
    const texts = words.map(({ text }) => text);
    const { at, unsureOfCd } = startOf(texts);
    const command = texts.slice(at);
    if (command.length === 0) return folder;
    if (command[0] === "cd") return unsureOfCd ? undefined : folderAfter(folder, command.slice(1));
    const starts = words.slice(at).map((word) => word.from);
    this.found.push({ words: command, folder, from, to: this.#at, starts });
    return folder;
  }

  #word(folder: Folder): Word {
    const word = { text: "", from: this.#at };
    for (;;) {
      const next = this.#line[this.#at];
      if (this.#quote(word, folder)) continue;
      if (next === "(" && word.text.endsWith("=")) {
        this.#at++;
        this.list(folder, ")", false);
      } else if (next === undefined || ENDS_WORD.test(next)) return word;
      else this.#character(word, next, folder, false);
    }
  }

  /** What stands in quotes, when one opens here: nothing in it ends a word, nor a `${ }`. */
  #quote(word: Word, folder: Folder): boolean {
    const start = this.#at;
    if (this.#skip("$'")) {
      this.#closing("'");
      word.text += this.#line.slice(start, this.#at);
    } else if (this.#skip("'")) {
      word.text += this.#until("'");
      this.#at++;
    } else if (this.#skip('"')) this.#quoted(word, folder);
    else return false;
    return true;
  }

  /** The same where the shell reads as in double quotes already, a quoted `${ }` or arithmetic: `'` opens in bash only. */
  #quoteWithin(word: Word, folder: Folder): boolean {
    return (this.#shell === "bash" || this.#sees('"')) && this.#quote(word, folder);
  }

  #quoted(word: Word, folder: Folder): void {
    for (;;) {
      const next = this.#line[this.#at];
      if (next === undefined) throw new Unreadable();
      if (next === '"') {
        this.#at++;
        return;
      }
      this.#character(word, next, folder, true);
    }
  }

  /** One character of a word, or what the shell puts in its place. */
  #character(word: Word, next: string, folder: Folder, quoted: boolean): void {
    const start = this.#at;
    this.#at++;
    if (next === "\\") {
      const escaped = this.#line[this.#at++];
      if (escaped !== "\n") word.text += escaped ?? "";
      return;
    }
    if (next !== "$" && next !== "`") {
      word.text += next;
      return;
    }
    if (next === "`") this.#closing("`");
    else if (this.#sees("(")) this.#parenthesis(folder, true);
    else if (this.#skip("{")) this.#braced(folder, quoted);
    word.text += this.#line.slice(start, this.#at);
  }

  /** Reads what a `(` opens: arithmetic, or commands. */
  #parenthesis(folder: Folder, keeps: boolean): void {
    if (this.#opensArithmetic()) this.#arithmetic(folder);
    else {
      this.#at++;
      this.list(folder, ")", keeps);
    }
  }

  #opensArithmetic(): boolean {
    if (!this.#sees("((")) return false;
    this.#arithmetics ??= arithmeticIn(this.#line);
    return this.#arithmetics.has(this.#at);
  }

  /** Reads a `(( ))` up to its end: `<<` shifts there and no word is a command, but what it computes is run. */
  #arithmetic(folder: Folder): void {
    this.#descend();
    this.#at += "((".length;
    const held: Word = { text: "", from: this.#at };
    for (let open = 0; open > 0 || !this.#skip("))"); ) {
      const next = this.#line[this.#at];
      if (next === undefined || (next === ")" && open === 0)) throw new Unreadable();
      if (next === "(") open++;
      else if (next === ")") open--;
      if (!this.#quoteWithin(held, folder)) this.#character(held, next, folder, false);
    }
    this.#depth--;
  }

  /**
   * Reads a `${ }` up to its end: a `}` in quotes or in what it computes does not close it, and the commands it
   * computes are kept.
   */
  #braced(folder: Folder, quoted: boolean): void {
    this.#descend();
    const held: Word = { text: "", from: this.#at };
    while (!this.#skip("}")) {
      const next = this.#line[this.#at];
      if (next === undefined) throw new Unreadable();
      const passed = quoted ? this.#quoteWithin(held, folder) : this.#quote(held, folder);
      if (!passed) this.#character(held, next, folder, quoted);
    }
    this.#depth--;
  }

  #descend(): void {
    if (++this.#depth > DEEPEST) throw new Unreadable();
  }

  #redirection(folder: Folder): void {
    const indented = this.#skip("<<-");
    const heredoc = indented || (!this.#sees("<<<") && this.#skip("<<"));
    if (!heredoc) while (/[<>&|]/.test(this.#line[this.#at] ?? "")) this.#at++;
    if (this.#skip("(")) {
      this.list(folder, ")", true);
      return;
    }
    while (BLANK.test(this.#line[this.#at] ?? "")) this.#at++;
    const target = this.#word(folder);
    if (heredoc) this.#heredocs.push({ end: target.text, indented });
  }

  #skipHeredocs(): void {
    for (const { end, indented } of this.#heredocs.splice(0)) {
      while (this.#at < this.#line.length) {
        const line = this.#until("\n");
        this.#at++;
        if ((indented ? line.replace(/^\t+/, "") : line) === end) break;
      }
    }
  }

  /** Passes the next `end` that no backslash hides. */
  #closing(end: string): void {
    while (this.#line[this.#at] !== end) {
      if (this.#at >= this.#line.length) throw new Unreadable();
      this.#at += this.#line[this.#at] === "\\" ? 2 : 1;
    }
    this.#at++;
  }

  /** What comes before the next `end`, or before the end of the line when it is a line that ends. */
  #until(end: "'" | "\n"): string {
    const found = this.#line.indexOf(end, this.#at);
    if (found < 0 && end === "'") throw new Unreadable();
    const text = this.#line.slice(this.#at, found < 0 ? undefined : found);
    this.#at += text.length;
    return text;
  }

  #sees(text: string): boolean {
    return this.#line.startsWith(text, this.#at);
  }

  #skip(text: string): boolean {
    const seen = this.#sees(text);
    if (seen) this.#at += text.length;
    return seen;
  }
}
