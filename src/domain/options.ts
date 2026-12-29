/** The options a command reads before its arguments. A word starting with `-` that is not here cannot be read. */
export interface Options {
  /** Take no value. Those of one letter may be written together: `-fv`. */
  flags: readonly string[];
  /** Take a value, the next word or the rest of their own: `-n 1`, `-n1`, `--max-args=1`. */
  valued: readonly string[];
  /** Flags that are written in a way a list cannot say. */
  alsoFlags?: RegExp;
  /** The options that go by two names, each long name with the one it is read as: given twice, the last one wins. */
  sameAs?: Readonly<Record<string, string>>;
  /** Words that end the options as `--` does: what follows is the command, as after `python -m`. */
  ends?: readonly string[];
}

interface Read {
  /** The first word that is not an option. */
  at: number;
  /** The value each option that takes one was given. */
  given: ReadonlyMap<string, string>;
}

export const NO_OPTIONS: Options = { flags: [], valued: [] };

/** `command`, the word of the shell and the file of its name. */
export const COMMAND: Options = { flags: ["-p"], valued: [] };

/** One option word as read: where the next word is, and the option it gave a value to. */
interface Taken {
  next: number;
  value?: readonly [name: string, value: string];
}

/** An option and the word after it, which is its value. */
function withNext(words: readonly string[], at: number, name: string): Taken | undefined {
  const value = words[at + 1];
  return value === undefined ? undefined : { next: at + 2, value: [name, value] };
}

/** A long option that takes a value, `--name value` or `--name=value`. */
function long(words: readonly string[], at: number, table: Options): Taken | undefined {
  const word = words[at] ?? "";
  if (table.valued.includes(word)) return withNext(words, at, word);
  const equals = word.indexOf("=");
  const name = word.slice(0, equals);
  if (equals < 0 || !table.valued.includes(name)) return undefined;
  return { next: at + 1, value: [name, word.slice(equals + 1)] };
}

/** Letters written together: flags, then at most one option with a value, which is the rest or the next word. */
function cluster(words: readonly string[], at: number, table: Options): Taken | undefined {
  const word = words[at] ?? "";
  for (let letter = 1; letter < word.length; letter++) {
    const name = `-${word[letter]}`;
    if (table.flags.includes(name)) continue;
    if (!table.valued.includes(name)) return undefined;
    const rest = word.slice(letter + 1);
    return rest ? { next: at + 1, value: [name, rest] } : withNext(words, at, name);
  }
  return { next: at + 1 };
}

/** Passes the options that stand from `from`; undefined at one the table does not know. */
export function optionsFrom(
  words: readonly string[],
  from: number,
  table: Options,
): Read | undefined {
  const given = new Map<string, string>();
  let at = from;
  for (;;) {
    const word = words[at] ?? "";
    if (word === "--" || table.ends?.includes(word)) return { at: at + 1, given };
    if (table.flags.includes(word) || table.alsoFlags?.test(word)) {
      at++;
      continue;
    }
    if (!word.startsWith("-") || word === "-") return { at, given };
    const taken = word.startsWith("--") ? long(words, at, table) : cluster(words, at, table);
    if (!taken) return undefined;
    if (taken.value) {
      const [name, value] = taken.value;
      given.set(table.sameAs?.[name] ?? name, value);
    }
    at = taken.next;
  }
}
