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

type Check = (value: unknown) => boolean;

const text: Check = (value) => typeof value === "string" && value !== "";
const oneOf =
  (values: readonly unknown[]): Check =>
  (value) =>
    values.includes(value);
const REFUSALS = ["always", "unless-allowed"] satisfies Rule["refused"][];

const PATTERN = { check: isPattern, expected: "a regular expression" };
const TEXT = { check: text, expected: "a text" };
const POSITIVE = { check: isPositive, expected: "a positive number" };

const FIELDS: Record<keyof Rule, { check: Check; expected: string; optional?: true }> = {
  class: TEXT,
  why: TEXT,
  match: PATTERN,
  onlyFiles: { ...PATTERN, optional: true },
  repositoryHas: { ...TEXT, optional: true },
  folder: { ...PATTERN, optional: true },
  cost: POSITIVE,
  timeout: { check: isTimeout, expected: `minutes, up to ${LONGEST_TIMEOUT}` },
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
    const written = isObject(rule) ? rule : undefined;
    const problem = written ? problemOf(written) : "must be an object";
    if (problem || !written) throw new Error(`rule ${index + 1}: ${problem}`);
    return ruleOf(written);
  });
  return { rules, caller };
}

/** Every field of a rule, for the docs that must name them all. */
export const RULE_FIELDS = Object.keys(FIELDS);

/** The fields written as a regular expression: said once, by the field table. */
const PATTERN_FIELDS = Object.entries(FIELDS)
  .filter(([, { check }]) => check === PATTERN.check)
  .map(([name]) => name);

/** A rule that `problemOf` passed: its fields as written, except the patterns, which become expressions. */
function ruleOf(written: Record<string, unknown>): Rule {
  const fields = Object.entries(written).map(([name, value]) => [
    name,
    PATTERN_FIELDS.includes(name) ? new RegExp(String(value)) : value,
  ]);
  return Object.fromEntries(fields) as Rule;
}

function problemOf(rule: Record<string, unknown>): string | undefined {
  const unknown = Object.keys(rule).find((name) => !Object.hasOwn(FIELDS, name));
  if (unknown) return `"${unknown}" is not a field of a rule`;
  for (const [name, { check, expected, optional }] of Object.entries(FIELDS)) {
    if (rule[name] === undefined && optional) continue;
    if (!check(rule[name])) return `"${name}" must be ${expected}`;
  }
  return undefined;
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
