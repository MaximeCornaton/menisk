import { readFileSync } from "node:fs";
import { isObject } from "../domain/json.ts";
import { isPositive, isTimeout, LONGEST_TIMEOUT, type Rule } from "../domain/rule.ts";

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

const PATTERN = { read: readPattern, expected: "a regular expression" };
const TEXT = { read: readText, expected: "a text" };

/** A field for each of the fields of `T`, each one reading what that field holds. */
type Fields<T> = { [Name in keyof T]-?: Field<T[Name]> };

/** Generic over `T`, so that the field of a name reads the type of that name. */
const fieldOf = <T, Name extends keyof T>(fields: Fields<T>, name: Name): Field<T[Name]> =>
  fields[name];

const FIELDS: Fields<Rule> = {
  class: TEXT,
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

/** Every field of a rule, for the docs that must name them all. */
export const RULE_FIELDS = Object.keys(FIELDS);

/** The fields written as a regular expression: said once, by the field table. */
export const PATTERN_FIELDS = Object.entries(FIELDS)
  .filter(([, { read }]) => read === readPattern)
  .map(([name]) => name);

/** {"rules": [...], "caller": "..."}, the caller being optional. No rule without a file. */
export function readRules(path: string, caller = CALLER): MachineRules {
  let content: string;
  try {
    content = readFileSync(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return { rules: [], caller };
    throw error;
  }
  try {
    return parseRules(content, caller);
  } catch (error) {
    throw new RulesFileError(`${path}: ${error instanceof Error ? error.message : error}`);
  }
}

export function parseRules(content: string, fallback = CALLER): MachineRules {
  const file: unknown = JSON.parse(content);
  if (!isObject(file) || !Array.isArray(file.rules)) throw new Error('"rules" must be a list');
  const { caller = fallback } = file;
  if (typeof caller !== "string" || caller === "") throw new Error('"caller" must be a text');
  const rules = file.rules.map((rule: unknown, index) => {
    try {
      if (!isObject(rule)) throw new Problem("must be an object");
      return ruleOf(rule);
    } catch (error) {
      if (error instanceof Problem) throw new Error(`rule ${index + 1}: ${error.message}`);
      throw error;
    }
  });
  return { rules, caller };
}

/** The fields a rule may leave out. */
type OptionalName = {
  [Name in keyof Rule]-?: undefined extends Rule[Name] ? Name : never;
}[keyof Rule];

/** What is wrong with a rule: its message is for the person who wrote it. */
class Problem extends Error {}

/** The rule as written, field by field through the reader of each, so the compiler checks its shape. */
function ruleOf(written: Record<string, unknown>): Rule {
  const unknown = Object.keys(written).find((name) => !Object.hasOwn(FIELDS, name));
  if (unknown) throw new Problem(`"${unknown}" is not a field of a rule`);
  const field = <Name extends keyof Rule>(name: Name): NonNullable<Rule[Name]> => {
    const { read, expected } = fieldOf<Rule, Name>(FIELDS, name);
    const value = read(written[name]);
    if (value === undefined) throw new Problem(`"${name}" must be ${expected}`);
    return value;
  };
  const optional = <Name extends OptionalName>(name: Name): NonNullable<Rule[Name]> | undefined =>
    written[name] === undefined ? undefined : field(name);
  const [onlyFiles, repositoryHas, folder, refused] = [
    optional("onlyFiles"),
    optional("repositoryHas"),
    optional("folder"),
    optional("refused"),
  ];
  return {
    class: field("class"),
    why: field("why"),
    match: field("match"),
    cost: field("cost"),
    timeout: field("timeout"),
    cached: field("cached"),
    ...(onlyFiles && { onlyFiles }),
    ...(repositoryHas && { repositoryHas }),
    ...(folder && { folder }),
    ...(refused && { refused }),
  };
}
