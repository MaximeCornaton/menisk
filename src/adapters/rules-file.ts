import { lstatSync, readFileSync } from "node:fs";
import { ANY_COMMAND, describesNothing } from "../domain/default-rules.ts";
import { isList, isObject, parseJson } from "../domain/json.ts";
import { isPositive, isTimeout, LONGEST_TIMEOUT, type Rule } from "../domain/rule.ts";
import { cannotBeRead, isFileSystemError, isImpossiblePath } from "./file-system-error.ts";

/** The rules file is wrong: its message is for the person who wrote it. */
export class RulesFileError extends Error {}

export interface MachineRules {
  /** In the order they are tried. */
  rules: Rule[];
  /** What an agent of this machine puts before a command to queue it. */
  caller: string;
}

const CALLER = "menisk run --";

/** What a field holds once read, or undefined when what was written is not that. */
type Reader<T> = (value: unknown) => T | undefined;

interface Field<T> {
  read: Reader<T>;
  /** What the person is told the field must be. */
  expected: string;
}

const REFUSALS = ["always", "unless-allowed"] satisfies Rule["refused"][];

const readText: Reader<string> = (value) =>
  typeof value === "string" && value !== "" ? value : undefined;
const readPattern: Reader<RegExp> = (value) => {
  try {
    const source = readText(value);
    return source === undefined ? undefined : new RegExp(source);
  } catch {
    return undefined;
  }
};
const readPositive: Reader<number> = (value) => (isPositive(value) ? value : undefined);
const readTimeout: Reader<number> = (value) => (isTimeout(value) ? value : undefined);
const readFlag: Reader<boolean> = (value) => (typeof value === "boolean" ? value : undefined);
const readRefusal: Reader<(typeof REFUSALS)[number]> = (value) =>
  REFUSALS.find((refusal) => refusal === value);

/** `other` is what a command no rule describes is called: a rule of a person never takes the name. */
const readClass: Reader<string> = (value) => {
  const name = readText(value);
  return name === undefined || describesNothing({ class: name }) ? undefined : name;
};

const PATTERN = { read: readPattern, expected: "a regular expression" };
const TEXT = { read: readText, expected: "a text" };

/** A field for each of the fields of `T`, each one reading what that field holds. */
type Fields<T> = { [Name in keyof T]-?: Field<T[Name]> };

/** Generic over `T`, so that the field of a name reads the type of that name. */
const fieldOf = <T, Name extends keyof T>(fields: Fields<T>, name: Name): Field<T[Name]> =>
  fields[name];

/** Every field of a rule, each with the reader that says what it holds. */
export const FIELDS: Fields<Rule> = {
  class: {
    read: readClass,
    expected: `a text, and not "${ANY_COMMAND.class}", the class of a command no rule describes`,
  },
  why: TEXT,
  match: PATTERN,
  onlyFiles: PATTERN,
  repositoryHas: TEXT,
  folder: PATTERN,
  cost: { read: readPositive, expected: "a positive number" },
  timeout: { read: readTimeout, expected: `minutes, up to ${LONGEST_TIMEOUT}` },
  cached: { read: readFlag, expected: "true or false" },
  refused: { read: readRefusal, expected: REFUSALS.join(" or ") },
};

/** Whether nothing at all lies at `path`: a link that leads nowhere, or round, is something a person put there. */
function nothingLiesAt(path: string): boolean {
  try {
    lstatSync(path);
    return false;
  } catch (error) {
    return isImpossiblePath(error);
  }
}

/** {"rules": [...], "caller": "..."}, the caller being optional. No rule when nothing lies at `path`. */
export function readRules(path: string, caller = CALLER): MachineRules {
  let content: string;
  try {
    content = readFileSync(path, "utf8");
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    if (nothingLiesAt(path)) return { rules: [], caller };
    throw new RulesFileError(cannotBeRead(path, error));
  }
  try {
    return parseRules(content, caller);
  } catch (error) {
    if (error instanceof RulesFileError) throw new RulesFileError(`${path}: ${error.message}`);
    throw error;
  }
}

export function parseRules(content: string, fallback = CALLER): MachineRules {
  const file = jsonOf(content);
  if (!isObject(file) || !isList(file.rules)) throw new RulesFileError('"rules" must be a list');
  const { caller = fallback } = file;
  if (typeof caller !== "string" || caller === "")
    throw new RulesFileError('"caller" must be a text');
  const rules = file.rules.map((rule: unknown, index) => ruleOf(rule, `rule ${index + 1}`));
  return { rules, caller };
}

function jsonOf(content: string): unknown {
  try {
    return parseJson(content);
  } catch (error) {
    throw new RulesFileError(error instanceof Error ? error.message : String(error));
  }
}

/** The fields a rule may leave out. */
type OptionalName = {
  [Name in keyof Rule]-?: undefined extends Rule[Name] ? Name : never;
}[keyof Rule];

/** The rule as written, field by field in the order of the table, through the reader of each. */
function ruleOf(written: unknown, label: string): Rule {
  const refuse = (message: string) => new RulesFileError(`${label}: ${message}`);
  if (!isObject(written)) throw refuse("must be an object");
  const unknown = Object.keys(written).find((name) => !Object.hasOwn(FIELDS, name));
  if (unknown) throw refuse(`"${unknown}" is not a field of a rule`);
  const field = <Name extends keyof Rule>(name: Name): NonNullable<Rule[Name]> => {
    const { read, expected } = fieldOf<Rule, Name>(FIELDS, name);
    const value = read(written[name]);
    if (value === undefined) throw refuse(`"${name}" must be ${expected}`);
    return value;
  };
  const optional = <Name extends OptionalName>(name: Name): { [Key in Name]?: Rule[Key] } => {
    const one: { [Key in Name]?: Rule[Key] } = {};
    if (written[name] !== undefined) one[name] = field(name);
    return one;
  };
  return wholeRule({
    class: field("class"),
    why: field("why"),
    match: field("match"),
    ...optional("onlyFiles"),
    ...optional("repositoryHas"),
    ...optional("folder"),
    cost: field("cost"),
    timeout: field("timeout"),
    cached: field("cached"),
    ...optional("refused"),
  });
}

/** A rule built field by field names every field of a `Rule`, the optional ones too, or it does not compile. */
function wholeRule<Built extends Rule>(
  built: Built & Record<Exclude<keyof Rule, keyof Built>, never>,
): Rule {
  return built;
}
