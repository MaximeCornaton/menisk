/**
 * The one reader of the secrets of a line, argument by argument. No grammar of a shell says where a secret ends: it ends
 * with its argument, which the process was given as a fact. In each argument, a name that says a secret and gives hides
 * what it gives, to the end. A variable that may hold anything and the user part of an address are read over the whole
 * argument too, and stretches that touch are one. A name that leaves nothing to give in its argument gives the next one.
 */
import type { NormalLine } from "./command-line.ts";
import {
  type GivenNames,
  givenNames,
  mayHoldSecret,
  saysSecret,
  writtenAsHeader,
} from "./secret-name.ts";
import { GIVES, variableOf } from "./words.ts";
import { WRAPPER_WORDS } from "./wrappers.ts";

// No pattern here repeats a group: on a long such repetition the engine of Bun gives up and answers no match, which
// would leave a secret in clear. Each repeats one class of characters.

const NAME = /[A-Za-z0-9_.-]+/g;
/** Brackets, quotes, backslashes and blanks: what stands around a mark and gives nothing by itself. */
const PASSED = /[\s()[\]{}'"`\\]*/y;
const BLANKS = /\s*/y;
/** What a mark is made of. */
const MARK_RUN = /[=:+>!?|]*/y;
const VARIABLE_GIVES = new RegExp(GIVES, "y");
/** What a variable is given when nothing but its argument ends it: up to a blank. */
const UP_TO_A_BLANK = /\S*/y;
export const ADDRESS = /:\/\//g;
/**
 * The user and password of an address: up to the last `@` before its host ends. It is tried once after each address
 * and stops at a `/`, which every address holds: no two tries read the same character.
 */
export const USER_PART = /[^/?#\s"']*@/y;
/** An option of its own, never taken for the value of the one before. */
const LONG_OPTION = /^--[A-Za-z]/;

/** A stretch of an argument. */
interface Span {
  from: number;
  to: number;
}

interface Reading {
  /** What is hidden of the argument, in order and apart from each other. */
  secrets: readonly Span[];
  /** It names a secret and holds no value of it: the next argument is its value. */
  givesNext: boolean;
}

/** What a sticky pattern matches at this place; empty when it matches nothing there. */
function matched(pattern: RegExp, text: string, at: number): string {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0] ?? "";
}

const endOf = (pattern: RegExp, text: string, at: number): number =>
  at + matched(pattern, text, at).length;

/**
 * Whether what stands at `at`, after a name that ends at `end`, is a mark. A colon is none when it is the colon of a
 * script or a host (`auth:test`, `HEAD:src/Token.ts`): what follows touches it on both sides, and the name is not
 * written as a header.
 */
function isMark(mark: string, argument: string, name: string, end: number, at: number): boolean {
  if (mark.includes("=")) return true;
  // `<password>v` gives, and `token > file` is a redirection.
  if (mark.startsWith(">") && matched(BLANKS, argument, at - 1) === "") return true;
  if (!mark.includes(":")) return false;
  const touches = at + 1 < argument.length && matched(PASSED, argument, at + 1) === "";
  return !(mark === ":" && at === end && touches && !writtenAsHeader(name));
}

/**
 * Where what a name that says a secret gives starts: the end of the argument when it gives the next one, undefined when
 * it gives nothing. An option needs no mark.
 */
function givenFrom(argument: string, name: string, end: number): number | undefined {
  const at = endOf(PASSED, argument, end);
  const mark = matched(MARK_RUN, argument, at);
  if (!isMark(mark, argument, name, end, at)) return name.startsWith("-") ? at : undefined;
  const after = at + mark.length;
  const nothingLeft = endOf(PASSED, argument, after) === argument.length;
  return nothingLeft ? argument.length : endOf(BLANKS, argument, after);
}

/** Where what the first name that says a secret and gives starts. */
function namedSecret(argument: string): number | undefined {
  for (const { 0: name, index } of argument.matchAll(NAME)) {
    if (!saysSecret(name)) continue;
    const from = givenFrom(argument, name, index + name.length);
    if (from !== undefined) return from;
  }
  return undefined;
}

/** The values of the variables that may hold anything, whatever their name says, each up to a blank. */
function variableValues(text: string, given: GivenNames): Span[] {
  const values: Span[] = [];
  let covered = 0;
  for (const { 0: name, index } of text.matchAll(NAME)) {
    const end = index + name.length;
    const from = endOf(VARIABLE_GIVES, text, end);
    // A variable inside a value already taken ends where that value does.
    if (from === end || end <= covered || !mayHoldSecret(name, given)) continue;
    covered = endOf(UP_TO_A_BLANK, text, from);
    values.push({ from, to: covered });
  }
  return values;
}

function userParts(text: string): Span[] {
  return [...text.matchAll(ADDRESS)].flatMap(({ 0: scheme, index }) => {
    const from = index + scheme.length;
    const user = matched(USER_PART, text, from);
    return user ? [{ from, to: from + user.length - 1 }] : [];
  });
}

/** The stretches that hold something, those that touch made one. */
function apart(spans: readonly Span[]): Span[] {
  const merged: Span[] = [];
  const inOrder = spans.filter(({ from, to }) => to > from).sort((a, b) => a.from - b.from);
  for (const span of inOrder) {
    const last = merged.at(-1);
    if (last && span.from <= last.to) last.to = Math.max(last.to, span.to);
    else merged.push({ ...span });
  }
  return merged;
}

/** Reads one argument; `assigns` says that the line is given a variable by it. */
function read(argument: string, assigns: boolean, given: GivenNames): Reading {
  const named = namedSecret(argument);
  const spans = userParts(argument);
  /** Where the value of an assignment starts: a wrapper gives one only by an argument that holds a `=`. */
  const value = argument.indexOf("=") + 1;
  if (assigns) spans.push({ from: value, to: argument.length });
  else for (const span of variableValues(argument, given)) spans.push(span);
  if (named !== undefined) spans.push({ from: named, to: argument.length });
  // A variable a wrapper gives empty is given: what follows is not its value.
  const givenEmpty = assigns && value === argument.length;
  return { secrets: apart(spans), givesNext: named === argument.length && !givenEmpty };
}

function masked(
  argument: string,
  secrets: readonly Span[],
  standIn: (secret: string) => string,
): string {
  let hidden = "";
  let kept = 0;
  for (const { from, to } of secrets) {
    hidden += argument.slice(kept, from) + standIn(argument.slice(from, to));
    kept = to;
  }
  return `${hidden}${argument.slice(kept)}`;
}

/** Whether an argument after a name that gives the next one is its value. */
const isValue = (argument: string): boolean =>
  argument !== "" && !WRAPPER_WORDS.has(argument) && !LONG_OPTION.test(argument);

/** Whether an argument is itself an option that says a secret: what follows it is hidden too. */
function isSecretOption(argument: string): boolean {
  const [name = ""] = argument.match(NAME) ?? [];
  return argument.startsWith("-") && saysSecret(name);
}

/**
 * The arguments of the line with each secret replaced by what `standIn` gives for it, as many as they were; undefined
 * when they hold none.
 */
export function replaceSecrets(
  { raw, assignments, assigned }: NormalLine,
  standIn: (secret: string) => string,
): string[] | undefined {
  const given = givenNames(assignments.map(variableOf));
  let found = false;
  let takesNext = false;
  const words = raw.map((argument, at) => {
    if (takesNext && isValue(argument)) {
      found = true;
      takesNext = isSecretOption(argument);
      return standIn(argument);
    }
    const { secrets, givesNext } = read(argument, assigned.has(at), given);
    takesNext = givesNext;
    if (secrets.length === 0) return argument;
    found = true;
    return masked(argument, secrets, standIn);
  });
  return found ? words : undefined;
}
