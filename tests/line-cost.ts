/**
 * How the time of every reader of a line grows with the line, on lines made of one piece over and over: what a try that
 * reads on from every piece pays for with the square of the length. Run by `tests/domain/line-cost.test.ts` in a process
 * of its own, whose expressions are not compiled (`BUN_JSC_useRegExpJIT=0`): the compiled engine hands a long line to
 * the other one, many times slower, so that a ratio would tell which engine read it and not how often.
 */
import { lineOf } from "../src/app/line-of.ts";
import { DEFAULT_RULES } from "../src/domain/default-rules.ts";
import { hideLine } from "../src/domain/redaction.ts";
import { simpleCommands } from "../src/domain/shell-line.ts";
import { readTool } from "../src/domain/tool-reading.ts";
import { costRatio, roughRatio } from "./cost.ts";

/** Characters of the short and of the long line. */
const SHORT = 1_000;
const LONG = 8_000;
/**
 * How many times longer the long line may take. Eight times the characters are eight times the work of a reader that
 * reads each once, and 64 times that of one that goes back.
 */
export const AT_MOST = 24;
/** The worst of the first look that are judged: more than the noise of a busy machine puts ahead of a true one. */
const JUDGED = 12;
/**
 * Ends a line in a way no name, option or version does, so that a try reads to the end before it gives up. The line
 * break is one that `.` does not read and `$` does not pass: a try that ends with `.*$` then starts again further on.
 */
const TAIL = "\n\t";

const PIECES = [
  ...["a ", "a", "é中 ", `"b" 'c' `, ".a", "a/", "; ", "x@y; "],
  ...["a=1 ", "a=1; ", "-a ", "-p x; ", "A=sh -c "],
];

/** The words that patterns name: a reader is tried on them. */
const wordsOf = (patterns: readonly ({ source: string } | undefined)[]) =>
  new Set(
    patterns.flatMap(
      (pattern) => pattern?.source.replaceAll(/\\./g, " ").match(/[a-z]{2,}/gi) ?? [],
    ),
  );
/** The rules that are expressions. The others ask the one reader of the tools, which is read here once for all. */
const EXPRESSIONS = DEFAULT_RULES.filter(({ match }) => match instanceof RegExp);
/** The words the expressions name: a rule that names a new one is tried on it. */
const NAMED = wordsOf(EXPRESSIONS.flatMap(({ match, onlyFiles }) => [match, onlyFiles]));
/** The programs of the tools: a word of the table that no expression reads is tried on its reader only. */
const TOOL_NAMES = [...wordsOf(DEFAULT_RULES.map(({ match }) => match))].filter(
  (word) => !NAMED.has(word),
);
const AROUND = (word: string) => [
  `${word} `,
  `${word}@`,
  `-${word} `,
  `/${word}@`,
  `; ${word} `,
  `${word}@x; `,
];

interface Reader {
  name: string;
  read: (line: string) => unknown;
}

const OF_THE_TOOLS: readonly Reader[] = [
  { name: "the reader of the tools", read: (line) => readTool(line.split(" ")) },
];
const READERS: readonly Reader[] = [
  ...EXPRESSIONS.map(({ class: name, match }) => ({
    name: `the rule ${name}`,
    read: (line: string) => match.exec(line, line.split(" ")),
  })),
  ...OF_THE_TOOLS,
  { name: "the shell line", read: (line) => simpleCommands(line, "/") },
  {
    name: "the secrets of one argument",
    read: (line) => hideLine(lineOf(["c", line]), () => ""),
  },
  { name: "the secrets of words", read: (line) => hideLine(lineOf(line.split(" ")), () => "") },
];
/** Each piece, with who is tried on it. */
const TRIED: readonly (readonly [piece: string, readers: readonly Reader[]])[] = [
  ...[...PIECES, ...[...NAMED].flatMap(AROUND)].map((piece) => [piece, READERS] as const),
  ...TOOL_NAMES.flatMap(AROUND).map((piece) => [piece, OF_THE_TOOLS] as const),
];

const lineOfPiece = (piece: string, length: number) =>
  piece.repeat(Math.ceil(length / piece.length)) + TAIL;

/**
 * The worst of the readers on the worst of the lines: how many times longer the long one takes it. The first one found
 * over the limit is told at once: looking on at readers that go back would outlast the limit of the test.
 */
export function worstGrowth() {
  const looked = [];
  for (const [piece, readers] of TRIED) {
    const short = lineOfPiece(piece, SHORT);
    const long = lineOfPiece(piece, LONG);
    for (const { name, read } of readers) {
      const acts = [() => read(short), () => read(long)] as const;
      const rough = roughRatio(...acts);
      if (rough >= AT_MOST) {
        const ratio = costRatio(...acts, AT_MOST);
        if (ratio >= AT_MOST) return { name, piece, ratio };
      }
      looked.push({ name, piece, acts, rough });
    }
  }
  const judged = looked
    .sort((a, b) => b.rough - a.rough)
    .slice(0, JUDGED)
    .map(({ name, piece, acts }) => ({ name, piece, ratio: costRatio(...acts, AT_MOST) }));
  return judged.reduce((worst, one) => (one.ratio > worst.ratio ? one : worst));
}

if (import.meta.main) console.log(JSON.stringify(worstGrowth()));
