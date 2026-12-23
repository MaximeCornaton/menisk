import { describe, expect, test } from "bun:test";
import { lineOf } from "../../src/app/line-of.ts";
import { hideLine } from "../../src/domain/redaction.ts";
import { FAKE_DIGEST } from "../support.ts";

/** What every drawn value holds, and no name, mark or place does: the property searches for it alone. */
const MARKER = "§";
/** How many lines each property draws, and the seed that draws them again. */
const DRAWN = 40_000;
const SEED = 20_261_223;

/** A small generator of numbers, seeded so that a failure is repeated (`mulberry32`). */
function drawing(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  const one = <T>(among: readonly T[]): T => {
    const drawn = among[Math.floor(next() * among.length)];
    if (drawn === undefined) throw new Error("nothing to draw from");
    return drawn;
  };
  return { one, count: (most: number) => Math.floor(next() * (most + 1)) };
}

type Drawing = ReturnType<typeof drawing>;

/** Names that say a secret, of every kind: a variable, a header, a key, a field, an option, glued to one. */
const NAMES = [
  "TOKEN",
  "db_password",
  "Authorization",
  "authorisation",
  "X-Api-Key",
  "api_key",
  "passphrase",
  "--token",
  "--private-key",
  "-PASSWORD",
  "-Dpassword",
  "-eSECRET",
] as const;
/** What may stand between such a name and its value. An option also needs none. */
const MARKS = [
  "=",
  " = ",
  "+=",
  ":=",
  "==",
  "=>",
  " !== ",
  " ?= ",
  ">",
  ": ",
  " : ",
  '": "',
  '\\":\\"',
  "']=",
  "[]=",
  ')="',
] as const;
const OPTION_MARKS = [...MARKS, " ", "\t", " \\\n ", " <<< ", " <<EOF\n", '" "'] as const;
/** What a value is made of, around the marker. */
const PIECES = [
  "a",
  " ",
  "\t",
  "\n",
  "'",
  '"',
  "\\",
  '\\"',
  "$(",
  ")",
  "$'",
  "`",
  ";",
  "&&",
  "|",
  ">",
  "<<EOF\n",
  "=",
  ":",
  "&",
  "@",
  "://",
  "{",
  "}",
  ",",
  "--",
  "-",
  "#",
] as const;
/** What stands before the name in its argument: alone, after words, in the text of a shell, quoted inside. */
const PLACES = [
  "",
  "run ",
  "x y; ",
  'curl -H "',
  "curl -d '",
  'echo "\\"',
  "A=1 ",
  "CI=1;",
  "USER=u&",
  'OUT="$(curl -H "',
  "BODY='{\\\"",
  "u https://u:p@h/?",
] as const;
/** The words of a line before the argument of the secret, and those before two arguments of a name and its value. */
const LEADS = [["tool"], ["sh", "-c"], ["curl", "-d"], ["env"], ["env", "-S"]] as const;
const OPTION_LEADS = [["tool"], ["curl", "-H"]] as const;

function value({ one, count }: Drawing): string {
  const pieces = () => Array.from({ length: count(5) }, () => one(PIECES)).join("");
  return `${pieces()}${MARKER}${pieces()}`;
}

/** A line with one secret, written in one argument. */
function oneArgument(draw: Drawing): string[] {
  const name = draw.one(NAMES);
  const mark = draw.one(name.startsWith("-") ? OPTION_MARKS : MARKS);
  return [...draw.one(LEADS), `${draw.one(PLACES)}${name}${mark}${value(draw)}`];
}

/** How a name may end its argument, so that the next one is its value. */
const ENDS = ["", "=", ":", '="', ": ", '" ', "')"] as const;

/** A line whose secret is the argument after the name. */
function nextArgument(draw: Drawing): string[] {
  const name = draw.one(NAMES);
  const end = draw.one(ENDS);
  // With no mark only an option gives the next argument.
  const mark = name.startsWith("-") || /[=:]/.test(end) ? end : `=${end}`;
  const secret = value(draw);
  // What starts like a long option is read as one, and never as a value.
  const read = secret.startsWith("--") ? `a${secret}` : secret;
  return [...draw.one(OPTION_LEADS), `${draw.one(PLACES)}${name}${mark}`, read];
}

/** What a line with nothing to hide is made of: no name that says a secret, no `=`, no `@`. */
const PLAIN = [
  "tsc",
  "author",
  "--authors",
  "bypass",
  "monkey",
  "a",
  "B",
  "-p",
  "--noEmit",
  " ",
  "\n",
  "'",
  '"',
  "\\",
  "$(",
  ")",
  ";",
  "&&",
  ">",
  "<<EOF",
  ":",
  "://",
  "/",
  ".",
  "?",
  "#",
  "{",
  "}",
  "[",
  "]",
] as const;
const MOST_PIECES = 12;
const MOST_ARGUMENTS = 4;

function plainLine({ one, count }: Drawing): string[] {
  const argument = () => Array.from({ length: count(MOST_PIECES) }, () => one(PLAIN)).join("");
  return ["tool", ...Array.from({ length: count(MOST_ARGUMENTS) }, argument)];
}

const hidden = (command: readonly string[]) => hideLine(lineOf(command), FAKE_DIGEST).raw;

/** The first drawn line of which `holds` is false, so that a failure shows one line and not thousands. */
function firstAgainst(
  draw: (from: Drawing) => string[],
  holds: (command: string[]) => boolean,
): string[] | undefined {
  const from = drawing(SEED);
  for (let line = 0; line < DRAWN; line++) {
    const command = draw(from);
    if (!holds(command)) return command;
  }
  return undefined;
}

const hidesTheMarker = (command: string[]) => !hidden(command).join(" ").includes(MARKER);

describe("the rule of secrets, on drawn lines", () => {
  test("nothing that stands after the mark of a secret name is left in its argument", () => {
    expect(firstAgainst(oneArgument, hidesTheMarker)).toBeUndefined();
  });

  test("nothing of the argument a secret name gives is left", () => {
    expect(firstAgainst(nextArgument, hidesTheMarker)).toBeUndefined();
  });

  test("a line with no secret name, no variable and no address is shown as written", () => {
    expect(
      firstAgainst(plainLine, (command) => Bun.deepEquals(hidden(command), command)),
    ).toBeUndefined();
  });
});
