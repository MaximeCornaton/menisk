import type { NormalLine } from "./command-line.ts";
import type { Digest } from "./digest.ts";
import { GIVES } from "./words.ts";
import { XARGS_TARGETS } from "./wrappers.ts";

/** The brand of a `HiddenLine`: only `hideLine` holds this key. */
const HIDDEN: unique symbol = Symbol("hidden");

/** A command line whose secrets are hidden, word by word, as `NormalLine` has them. The only line a task or a shown line is made from. */
export interface HiddenLine {
  readonly [HIDDEN]: true;
  /** What the agent wrote. */
  readonly raw: readonly string[];
  /** The command behind the wrappers. */
  readonly words: readonly string[];
  /** The variables the wrappers gave it. */
  readonly assignments: readonly string[];
}

/** Marks what stands for a value that is not kept. */
const MARK = "#";

/** What a name says when it is of a value that must not be read: `token`, `MyPassword`, `--api-key`, `--auth-header`. */
const SAYS_SECRET =
  "token|secret|passw(?:or)?d|passphrase|pwd|(?:api|private|access)[-_]?key|auth(?!or(?!i[sz]))|credential";
/**
 * A name made of these characters that says a secret, in any case. Read ahead once, then taken whole: a long word is
 * not tried again and again.
 */
const secretName = (characters: string) =>
  `(?i:(?=${characters}*(?:${SAYS_SECRET}))${characters}+)`;
/** A name of an option or of a header that says a secret. */
const DASHED_NAME = secretName(String.raw`[\w-]`);
/** A long option whose name says a secret: `--token`, `--api-key`. */
const SECRET_OPTION = `--${DASHED_NAME}`;
const UPPERCASE_NAME = "[A-Z_][A-Z0-9_]*";
/** What may stand before a variable in a word or in a line for a shell: a space, `=`, a separator, a quote. */
const BEFORE_A_NAME = String.raw`(?<=^|[\s=;&|?(){'"\x60])`;
/**
 * What makes `name:` the start of a header, and not a word with a colon such as the script `auth:test`. HTTP writes
 * `Name: value`, the space after the colon optional, and the name in capitals and hyphens. So a name with a capital is
 * one; a name in lowercase is one when it has a hyphen and the space. `authorization` is one however it is written.
 */
const HEADER_NAMES = [
  String.raw`(?i:[\w-]*authorization):\s*`,
  String.raw`(?=[\w-]*[A-Z])${DASHED_NAME}:\s*`,
  String.raw`(?=\w*-)${DASHED_NAME}:\s+`,
];
/** The words of a header that come before the credential, and stay. */
const AUTH_SCHEME = "bearer|basic|token";

/** A shape of text that holds a secret: what stands in front of it, which stays, and the secret itself. Sources of regular expressions, without a capturing group. */
interface Shape {
  before: string;
  hidden: string;
}

/**
 * The shapes in which a secret is written in a command line, wherever the line shows them: a word or inside a word that
 * is a shell line. The one list of what is hidden of a text by its own writing; anything else stays.
 */
const SHAPES: readonly Shape[] = [
  // `NAME=value`: the name in capitals, or saying a secret in any case.
  {
    before: `${BEFORE_A_NAME}(?:${UPPERCASE_NAME}|${secretName(String.raw`\w`)})${GIVES}`,
    hidden: String.raw`\S+`,
  },
  // `--token=value`, and `--token value` inside a shell line.
  { before: String.raw`(?<![\w-])${SECRET_OPTION}(?:=|\s+(?!-))`, hidden: String.raw`\S+` },
  // `Authorization: Bearer value`, `X-Api-Key: value`: up to the quote that closes the header.
  {
    before: String.raw`(?<![\w-])(?:${HEADER_NAMES.join("|")})(?:(?i:${AUTH_SCHEME})\s+)?`,
    hidden: String.raw`\S(?:[^'"]|['"](?!\s|$))*`,
  },
  // `scheme://user:password@host`: up to the last `@` that comes before the host.
  { before: "://", hidden: String.raw`[^\s/?#]+(?=@)` },
];

const SCANS = SHAPES.map(({ before, hidden }) => new RegExp(`(${before})${hidden}`, "g"));

/** A long option that is given its value in the next word. */
const OPTION_ALONE = new RegExp(`^${SECRET_OPTION}$`);

/** Where a secret stands in a text: its first character and the one after its last. */
type Range = readonly [from: number, to: number];

function shapeRanges(text: string): Range[] {
  return SCANS.flatMap((scan) =>
    Array.from(text.matchAll(scan), (found): Range => {
      const [whole, before = ""] = found;
      return [found.index + before.length, found.index + whole.length];
    }),
  );
}

/** Where the text writes the value of a variable a wrapper gave the command, in any case and under any name. */
function givenRanges(text: string, assignment: string): Range[] {
  const value = assignment.indexOf("=") + 1;
  const ranges: Range[] = [];
  if (value === assignment.length) return ranges;
  for (let at = text.indexOf(assignment); at >= 0; at = text.indexOf(assignment, at + 1))
    ranges.push([at + value, at + assignment.length]);
  return ranges;
}

/** The same places in order, those that overlap made one, so that no part of a secret is left beside another. */
function merged(ranges: readonly Range[]): Range[] {
  const places: Range[] = [];
  for (const [from, to] of ranges.toSorted(([a], [b]) => a - b)) {
    const last = places.at(-1);
    if (last && from < last[1]) places[places.length - 1] = [last[0], Math.max(last[1], to)];
    else places.push([from, to]);
  }
  return places;
}

/** The text with each secret replaced. */
function replaced(text: string, ranges: Range[], standIn: (value: string) => string): string {
  let kept = 0;
  let result = "";
  for (const [from, to] of merged(ranges)) {
    result += text.slice(kept, from) + standIn(text.slice(from, to));
    kept = to;
  }
  return result + text.slice(kept);
}

/**
 * What a command line keeps of its secrets: a value is replaced by a digest, which tells equal values apart and gives
 * nothing back. Every variable a wrapper gave the command is hidden wherever it stands in the line, in a word of its own
 * or inside the one `env -S` splits, the word that follows a long option naming a secret is hidden, and so is each
 * shape of `SHAPES` in every word. The digest is asked for only
 * when there is a value to hide, and once for each value.
 * Pure rule, and the one entry point: the task and the line shown are both made from what it returns.
 */
export function hideLine(line: NormalLine, digest: Digest): HiddenLine {
  const digests = new Map<string, string>();
  const standIn = (value: string): string => {
    const digested = digests.get(value) ?? digest(value);
    digests.set(value, digested);
    return `${MARK}${digested}`;
  };
  // The words behind the wrappers are words of the line as written: each text is read once.
  const read = new Map<string, string>();
  const hideText = (text: string): string => {
    let hidden = read.get(text);
    if (hidden === undefined) {
      const given = line.assignments.flatMap((assignment) => givenRanges(text, assignment));
      hidden = replaced(text, [...shapeRanges(text), ...given], standIn);
      read.set(text, hidden);
    }
    return hidden;
  };
  const hideWords = (words: readonly string[]): string[] =>
    words.map((word, at) => {
      // What a wrapper wrote for the words it reads is no value: nobody typed it.
      const askedForValue =
        OPTION_ALONE.test(words[at - 1] ?? "") &&
        word !== "" &&
        word !== XARGS_TARGETS &&
        !word.startsWith("-");
      return askedForValue ? standIn(word) : hideText(word);
    });
  return {
    [HIDDEN]: true,
    raw: hideWords(line.raw),
    words: hideWords(line.words),
    assignments: hideWords(line.assignments),
  };
}
