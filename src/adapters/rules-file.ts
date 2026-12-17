import { readFileSync } from "node:fs";
import { LONGEST_TIMEOUT, type Rule } from "../domain/rule.ts";

/** The rules file is wrong: its message is for the person who wrote it. */
export class RulesFileError extends Error {}

export interface MachineRules {
  /** In the order they are tried. */
  rules: Rule[];
  /** What an agent of this machine puts before a command to queue it. */
  caller: string;
}

const CALLER = "menisk run --";

type Check = (value: unknown) => boolean;

const text: Check = (value) => typeof value === "string" && value !== "";
const positive: Check = (value) => typeof value === "number" && value > 0;
const oneOf =
  (values: readonly unknown[]): Check =>
  (value) =>
    values.includes(value);
const REFUSALS = ["always", "unless-allowed"] satisfies Rule["refused"][];

const minutes: Check = (value) => positive(value) && Number(value) <= LONGEST_TIMEOUT;

const PATTERN = { check: isPattern, expected: "a regular expression" };
const TEXT = { check: text, expected: "a text" };
const POSITIVE = { check: positive, expected: "a positive number" };

const FIELDS: Record<keyof Rule, { check: Check; expected: string; optional?: true }> = {
  class: TEXT,
  why: TEXT,
  match: PATTERN,
  onlyFiles: { ...PATTERN, optional: true },
  repositoryHas: { ...TEXT, optional: true },
  cost: POSITIVE,
  timeout: { check: minutes, expected: `minutes, up to ${LONGEST_TIMEOUT}` },
  cached: { check: oneOf([true, false]), expected: "true or false" },
  refused: { check: oneOf(REFUSALS), expected: REFUSALS.join(" or "), optional: true },
};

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
    const problem = problemOf(rule);
    if (problem) throw new Error(`rule ${index + 1}: ${problem}`);
    return ruleOf(rule as RawRule);
  });
  return { rules, caller };
}

type RawRule = Omit<Rule, "match" | "onlyFiles"> & { match: string; onlyFiles?: string };

function ruleOf({ match, onlyFiles, ...rest }: RawRule): Rule {
  const rule = { ...rest, match: new RegExp(match) };
  return onlyFiles === undefined ? rule : { ...rule, onlyFiles: new RegExp(onlyFiles) };
}

function problemOf(rule: unknown): string | undefined {
  if (!isObject(rule)) return "must be an object";
  const unknown = Object.keys(rule).find((name) => !Object.hasOwn(FIELDS, name));
  if (unknown) return `"${unknown}" is not a field of a rule`;
  for (const [name, { check, expected, optional }] of Object.entries(FIELDS)) {
    if (rule[name] === undefined && optional) continue;
    if (!check(rule[name])) return `"${name}" must be ${expected}`;
  }
  return undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPattern(value: unknown): boolean {
  if (typeof value !== "string" || value === "") return false;
  try {
    new RegExp(value);
    return true;
  } catch {
    return false;
  }
}
