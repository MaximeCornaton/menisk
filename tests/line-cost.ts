/**
 * How the time of the general rules and of the hook's reading of a line grows with the line, on lines made of one piece
 * over and over: what a try that reads on from every piece pays for with the square of the length. The cost of the
 * search for secrets is held by `tests/domain/redaction.test.ts`. Run by `tests/domain/line-cost.test.ts` in a process
 * of its own, whose expressions are not compiled (`BUN_JSC_useRegExpJIT=0`): the compiled engine hands a long line to
 * the other one, many times slower, so that a ratio would tell which engine read it and not how often.
 */
import { lineOf } from "../src/app/line-of.ts";
import { refusalsOn } from "../src/app/refusals-on.ts";
import { DEFAULT_RULES } from "../src/domain/default-rules.ts";
import { hears } from "../src/domain/heard.ts";
import { refusalsOf } from "../src/domain/person-rules.ts";
import { askedOf } from "../src/domain/queued-form.ts";
import type { Rule } from "../src/domain/rule.ts";
import { simpleCommands } from "../src/domain/shell-line.ts";
import { asRulesRead, readTool, runOf } from "../src/domain/tool-reading.ts";
import { costRatio, roughRatio } from "./cost.ts";

/**
 * Characters of the short and of the long line. From about 500 to 1,000, the engine most likely starts to ask the
 * system for the memory of its tries: a reader that reads each character once then takes up to 5 times longer for twice
 * the characters, and from 2,000 on twice longer (measured on Linux, x64 and arm64).
 */
const SHORT = 2_000;
const LONG = 16_000;
/**
 * How many times longer the long line may take. Eight times the characters are eight times the work of a reader that
 * reads each once, and 64 times that of one that goes back.
 */
export const AT_MOST = 24;
/** The worst of the first look of a part that are judged: more than the noise of a busy machine puts ahead of a true one. */
const JUDGED = 12;
/**
 * Ends a line in a way no name, option or version does, so that a try reads to the end before it gives up. The line
 * break is one that `.` does not read and `$` does not pass: a try that ends with `.*$` then starts again further on.
 */
const TAIL = "\n\t";

const PIECES = [
  ...["a ", "a", "é中 ", `"b" 'c' `, ".a", "a/", "; ", "x@y; "],
  ...["a=1 ", "a=1; ", "-a ", "-a; ", "-p x; ", "A=sh -c "],
  // Pipelines, the queued form and what stands before a program, for the rules of a person.
  ...["a | ", "a |\n", "menisk run -- ", "-- ", "timeout 5 ", "time ", ">o "],
  // What the shell computes in braces: closed, held one in another, and never closed.
  ...[`\${a:-'}'} `, `"\${a:-don't}" `, `\${a:-`],
  // What makes a line be read twice, and arithmetic: closed, and never closed.
  ...[`"\${a//'"'/b}" `, "$((1<<2)) ", "(( ", "$(( "],
  // Parentheses in one command, which never ends: after its program, and after words of the shell alone.
  ...["a (b) ", "[[ ((a|b)) ]] ", "! (b) "],
  // A runner or node that is the value of the one before it, and the path of a script of a package.
  ...["npm -w ", "node -r ", "yarn workspace ", "/node_modules/.bin/a"],
  // Blanks to a text editor, characters of a word to a shell.
  ...["a\u00a0", "a\r"],
];

const AROUND = (word: string) => [
  `${word} `,
  `${word}@`,
  `-${word} `,
  `/${word}@`,
  `; ${word} `,
  `${word}@x; `,
];

/** The words a rule names, so that a rule that names a new one is tried on it. */
const namedBy = ({ match, onlyFiles }: Rule): readonly string[] =>
  [match, onlyFiles].flatMap(
    (pattern) => pattern?.source.replaceAll(/\\./g, " ").match(/[a-z]{2,}/gi) ?? [],
  );

interface Reader {
  name: string;
  read: (line: string) => unknown;
  pieces: readonly string[];
}

/** The rules that are expressions. The others ask the one reader of the tools, which is read here once for all. */
const EXPRESSIONS = DEFAULT_RULES.filter(({ match }) => match instanceof RegExp);

/** The pieces, and those around each word the rules name. */
const piecesFor = (rules: readonly Rule[]) => [
  ...PIECES,
  ...[...new Set(rules.flatMap(namedBy))].flatMap(AROUND),
];

/** What the hook does of a line before it loads anything: its commands, each read and heard or not. */
const hookReading = (line: string, own: readonly Rule[] = []) =>
  simpleCommands(line, "/").filter(({ words }) => hears(lineOf(words), own));

/** Rules that send the search on through the whole text, and one that starts nowhere. */
const RULES_OF_A_PERSON = ["a*", "* a * zz", "zz *", "a a zz"].flatMap((pattern) =>
  refusalsOf(pattern, "f"),
);

const PERSON = { refusals: () => ({ rules: RULES_OF_A_PERSON, unread: [] }) };

/** What the hook does of a line when a rule of the person is read: the one door, asked of each command. */
function personReading(line: string) {
  const person = refusalsOn(undefined, [PERSON], {});
  return askedOf(line, simpleCommands(line, "/")).filter(({ asked }) => person.speakOf(asked));
}

const READERS: readonly Reader[] = [
  ...EXPRESSIONS.map((rule) => ({
    name: `the rule ${rule.class}`,
    read: (line: string) => rule.match.exec(line, line.split(" ")),
    pieces: piecesFor([rule]),
  })),
  { name: "the reading for the rules of a person", read: personReading, pieces: PIECES },
  // The words of the table are among those of all the rules.
  {
    name: "the reader of the tools",
    read: (line) => readTool(line.split(" ")),
    pieces: piecesFor(DEFAULT_RULES),
  },
  { name: "the line as the rules read it", read: asRulesRead, pieces: piecesFor(DEFAULT_RULES) },
  { name: "the program of a line", read: (line) => runOf(line.split(" ")), pieces: PIECES },
  { name: "the reading of the hook", read: (line) => hookReading(line), pieces: PIECES },
  {
    name: "a rule of the person that reads on",
    read: (line) => hookReading(line, [OWN]),
    pieces: ["deploy "],
  },
  // Only a command that names a known program is read to its end.
  {
    name: "the reading of the hook, after npx",
    read: (line) => hookReading(`npx ${line}`),
    pieces: PIECES,
  },
];

/** One whose every try reads to the end of the line. */
const OWN: Rule = {
  class: "deploy",
  why: "w",
  match: /deploy .*--prod/,
  cost: 4,
  timeout: 30,
  cached: false,
};

const lineOfPiece = (piece: string, length: number) =>
  piece.repeat(Math.ceil(length / piece.length)) + TAIL;

/** Every reader on every piece of its own, dealt out in turn: a part holds as much of each reader as the others. */
const LOOKS = READERS.flatMap(({ name, read, pieces }) =>
  pieces.map((piece) => ({ name, read, piece })),
);
/** The parts the looks are cut in, each for a process of its own: one that did them all would outlast a slow machine. */
export const PARTS = 3;

/**
 * The worst of the readers on the worst of the lines of a part: how many times longer the long one takes it. The first
 * one found over the limit is told at once: looking on at readers that go back would outlast the limit of the test.
 */
function worstGrowth(part: number) {
  const looked = [];
  for (const { name, read, piece } of LOOKS.filter((_, place) => place % PARTS === part)) {
    const short = lineOfPiece(piece, SHORT);
    const long = lineOfPiece(piece, LONG);
    const acts = [() => read(short), () => read(long)] as const;
    const rough = roughRatio(...acts);
    if (rough >= AT_MOST) {
      const ratio = costRatio(...acts, AT_MOST);
      if (ratio >= AT_MOST) return { name, piece, ratio };
    }
    looked.push({ name, piece, acts, rough });
  }
  const judged = looked
    .sort((a, b) => b.rough - a.rough)
    .slice(0, JUDGED)
    .map(({ name, piece, acts }) => ({ name, piece, ratio: costRatio(...acts, AT_MOST) }));
  return judged.reduce((worst, one) => (one.ratio > worst.ratio ? one : worst));
}

if (import.meta.main) console.log(JSON.stringify(worstGrowth(Number(Bun.argv[2]))));
