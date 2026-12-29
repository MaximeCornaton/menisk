import { COMMAND, NO_OPTIONS, type Options, optionsFrom } from "./options.ts";
import { ASSIGNMENT, isComputed } from "./words.ts";

/** One word of a stage: what the shell makes of it, and the line from it to the next word, redirections included. */
export interface TypedWord {
  text: string;
  typed: string;
}

/** One command of a pipeline as it was typed, variables and keywords included. */
export interface Stage {
  /** What was typed before its first word, from the separator that leads to it: a `|`, a `;`, the last of `&&`. */
  head: string;
  words: readonly TypedWord[];
}

/** One program started by a shell line. */
export interface SimpleCommand {
  /** The program and its arguments, as the shell splits them. What it computes is left as written. */
  words: readonly string[];
  /** Where it starts, undefined after a `cd` that cannot be told, as in `cd "$x"`. */
  folder: Folder;
  stage: Stage;
  /** The stages of the pipeline it stands in, its own among them. */
  pipeline: readonly Stage[];
}

type Folder = string | undefined;

/** A word as it is read: where it starts in the line, and what the shell makes of it. */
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
  ["builtin", NO_OPTIONS],
  ["noglob", NO_OPTIONS],
]);
/** The one that runs a `cd` in one shell (bash) and not in another (zsh). */
const UNSURE_OF_CD = "command";
/**
 * What the shell parts a line into words by, outside of quotes: these and a new line, and nothing else. Any other
 * character is one of a word, a no-break space and a carriage return included.
 */
export const BLANKS = " \t";
const SEPARATORS = ";&|";
const METACHARACTERS = `${SEPARATORS}<>()`;
const BLANK = new RegExp(`[${BLANKS}]`);
/** Each of these is read by the list: a word that stopped at another character would leave the reader where it is. */
const ENDS_WORD = new RegExp(`[${BLANKS}\n${METACHARACTERS}]`);
/** A word that names the file descriptor of a redirection glued to it, as the `2` of `2>` or `{fd}>`. */
const DESCRIPTOR = /^(\d+|\{\w+\})$/;

/**
 * The commands of a line started in a folder, those inside `( )` and `$( )` included, without their variables and their
 * redirections. None when the line cannot be read: a quote or a parenthesis without its end.
 */
export function simpleCommands(line: string, folder: string): SimpleCommand[] {
  const reader = new Reader(line);
  try {
    reader.list(folder, undefined);
    return reader.found;
  } catch (error) {
    if (error instanceof Unreadable) return [];
    throw error;
  }
}

/** The command of words already split, as those of an argument list: they are typed with one blank between them. */
export function commandOfWords(words: readonly string[], folder: string): SimpleCommand {
  const stage = { head: "", words: words.map((text) => ({ text, typed: `${text} ` })) };
  return { words: words.slice(commandStart(words)), folder, stage, pipeline: [stage] };
}

function folderAfter(folder: Folder, [to, ...others]: readonly string[]): Folder {
  if (!to || isComputed(to) || to.startsWith("-") || others.length > 0) return undefined;
  if (to.startsWith("/")) return to;
  return folder && `${folder}/${to}`;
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
  #at = 0;
  /** The ends of the heredocs whose text starts on the next line. */
  #heredocs: { end: string; indented: boolean }[] = [];

  constructor(line: string) {
    this.#line = line;
  }

  /** Reads commands up to `end`. A `cd` inside parentheses holds until they close. */
  list(start: Folder, end: ")" | undefined): void {
    let words: Word[] = [];
    let folder = start;
    let begin = this.#at;
    let pipeline: Stage[] = [];
    /** Whether a `|` waits for its command, which may then stand on a next line. */
    let piped = false;
    const endCommand = () => {
      folder = this.#command(begin, words, folder, pipeline);
      words = [];
    };
    for (;;) {
      const next = this.#line[this.#at];
      if (next === end) {
        endCommand();
        this.#at++;
        return;
      }
      if (next === undefined || next === ")") throw new Unreadable();
      if (this.#skip("\\\n")) continue;
      if (BLANK.test(next)) this.#at++;
      else if (next === "#") this.#until("\n");
      else if (next === "\n") {
        const ends = !piped || words.length > 0;
        if (ends) {
          endCommand();
          pipeline = [];
          piped = false;
        }
        this.#at++;
        this.#skipHeredocs();
        if (ends) begin = this.#at;
      } else if (next === "<" || next === ">" || this.#sees("&>")) {
        // The descriptor of `2>` was read as a word.
        const last = words.at(-1);
        if (last && DESCRIPTOR.test(this.#line.slice(last.from, this.#at))) words.pop();
        this.#redirection(folder);
      } else if (SEPARATORS.includes(next)) {
        endCommand();
        begin = this.#at;
        piped = this.#separator();
        if (!piped) pipeline = [];
      } else if (next === "(") {
        piped = false;
        this.#at++;
        // After a word, it is a function or a list of values.
        if (words.length === 0) this.list(folder, ")");
        else this.#ignored(folder);
      } else {
        const start = this.#at;
        words.push(this.#word(folder));
        // A character that neither the list nor a word takes would hold the reader for ever.
        if (this.#at === start) throw new Unreadable();
      }
    }
  }

  /** Passes a separator, and tells whether it is a pipe. */
  #separator(): boolean {
    if (this.#skip("||")) return false;
    if (this.#skip("|&") || this.#skip("|")) return true;
    this.#at++;
    return false;
  }

  /** What was typed from `begin` to here, undefined when it is blank. */
  #stage(begin: number, words: readonly Word[]): Stage | undefined {
    const head = this.#line.slice(begin, words[0]?.from ?? this.#at);
    if (words.length === 0 && head.trim() === "") return undefined;
    return {
      head,
      words: words.map(({ text, from }, place) => ({
        text,
        typed: this.#line.slice(from, words[place + 1]?.from ?? this.#at),
      })),
    };
  }

  /** Keeps a command, adds it to its pipeline, and tells the folder of the next one. */
  #command(begin: number, words: readonly Word[], folder: Folder, pipeline: Stage[]): Folder {
    const stage = this.#stage(begin, words);
    if (!stage) return folder;
    pipeline.push(stage);
    const texts = words.map(({ text }) => text);
    const { at, unsureOfCd } = startOf(texts);
    const command = texts.slice(at);
    if (command.length === 0) return folder;
    if (command[0] === "cd") return unsureOfCd ? undefined : folderAfter(folder, command.slice(1));
    this.found.push({ words: command, folder, stage, pipeline });
    return folder;
  }

  #word(folder: Folder): Word {
    const word = { text: "", from: this.#at };
    for (;;) {
      const next = this.#line[this.#at];
      const start = this.#at;
      if (this.#skip("$'")) {
        this.#closing("'");
        word.text += this.#line.slice(start, this.#at);
      } else if (this.#skip("'")) {
        word.text += this.#until("'");
        this.#at++;
      } else if (next === '"') {
        this.#at++;
        this.#quoted(word, folder);
      } else if (next === "(" && word.text.endsWith("=")) {
        this.#at++;
        this.#ignored(folder);
      } else if (next === undefined || ENDS_WORD.test(next)) return word;
      else this.#character(word, next, folder);
    }
  }

  #quoted(word: Word, folder: Folder): void {
    for (;;) {
      const next = this.#line[this.#at];
      if (next === undefined) throw new Unreadable();
      if (next === '"') {
        this.#at++;
        return;
      }
      this.#character(word, next, folder);
    }
  }

  /** One character of a word, or what the shell puts in its place. */
  #character(word: Word, next: string, folder: Folder): void {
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
    else if (this.#skip("(")) this.list(folder, ")");
    else if (this.#skip("{")) this.#closing("}");
    word.text += this.#line.slice(start, this.#at);
  }

  #redirection(folder: Folder): void {
    const indented = this.#skip("<<-");
    const heredoc = indented || (!this.#sees("<<<") && this.#skip("<<"));
    if (!heredoc) while (/[<>&|]/.test(this.#line[this.#at] ?? "")) this.#at++;
    if (this.#skip("(")) {
      this.list(folder, ")");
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

  /** Reads up to the end of parentheses, and keeps no command of what they hold. */
  #ignored(folder: Folder): void {
    const kept = this.found.length;
    this.list(folder, ")");
    this.found.length = kept;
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
