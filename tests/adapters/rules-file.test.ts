import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseRules, RulesFileError, readRules } from "../../src/adapters/rules-file.ts";

const RULE = {
  class: "type-check",
  why: "reason",
  match: "^tsc",
  cost: 4,
  timeout: 30,
  cached: true,
};
const parse = (...rules: unknown[]) => parseRules(JSON.stringify({ rules }));

describe("parseRules", () => {
  test("reads every field", () => {
    const full = {
      ...RULE,
      onlyFiles: "x$",
      repositoryHas: "apps/a",
      folder: "^(apps/a/)?$",
      refused: "always",
    };
    expect(parse(RULE, full).rules).toEqual([
      { ...RULE, match: /^tsc/ },
      {
        ...full,
        match: /^tsc/,
        onlyFiles: /x$/,
        folder: new RegExp(full.folder),
        refused: "always",
      },
    ]);
  });

  test.each([
    ['rule 1: "cost" must be a positive number', { ...RULE, cost: 0 }],
    ['rule 1: "timeout" must be minutes, up to 1440', { ...RULE, timeout: "30" }],
    ['rule 1: "timeout" must be minutes, up to 1440', { ...RULE, timeout: 1441 }],
    ['rule 1: "cached" must be true or false', { ...RULE, cached: undefined }],
    ['rule 1: "match" must be a regular expression', { ...RULE, match: "(" }],
    ['rule 1: "onlyFiles" must be a regular expression', { ...RULE, onlyFiles: "" }],
    ['rule 1: "folder" must be a regular expression', { ...RULE, folder: "(" }],
    ['rule 1: "folder" must be a regular expression', { ...RULE, folder: "" }],
    ['rule 1: "why" must be a text', { ...RULE, why: "" }],
    ['rule 1: "refused" must be always or unless-allowed', { ...RULE, refused: true }],
    ['rule 1: "time" is not a field of a rule', { ...RULE, time: 3 }],
    ["rule 1: must be an object", "tsc"],
  ])("%s", (message, rule) => {
    expect(() => parse(rule)).toThrow(message);
  });

  test("every field that must be a regular expression becomes one, by one path", () => {
    const full = {
      ...RULE,
      onlyFiles: "x$",
      repositoryHas: "apps/a",
      folder: "a/$",
      refused: "always",
    };
    const parsed = new Map(Object.entries(parse(full).rules[0] ?? {}));
    const refusesAPattern = (name: string) => {
      try {
        parse({ ...full, [name]: "(" });
        return false;
      } catch (error) {
        return String(error).includes("must be a regular expression");
      }
    };
    const patterns = Object.keys(full).filter(refusesAPattern);
    expect(patterns).toContain("folder");
    for (const name of Object.keys(full))
      expect(parsed.get(name) instanceof RegExp).toBe(patterns.includes(name));
  });

  test("what the machine puts before a command, menisk run when the file does not say", () => {
    expect(parse().caller).toBe("menisk run --");
    expect(parseRules('{"caller": "/tools/heavy.sh", "rules": []}').caller).toBe("/tools/heavy.sh");
    expect(() => parseRules('{"caller": 3, "rules": []}')).toThrow('"caller" must be a text');
  });

  test("the file is a list of rules", () => {
    expect(() => parseRules("[]")).toThrow('"rules" must be a list');
  });
});

describe("readRules", () => {
  test("no file, no rule", () => {
    expect(readRules("/nowhere/rules.json")).toEqual({ rules: [], caller: "menisk run --" });
  });

  test("an error names the file", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const path = join(folder, "rules.json");
    writeFileSync(path, "{");
    expect(() => readRules(path)).toThrow(RulesFileError);
    expect(() => readRules(path)).toThrow(path);
    rmSync(folder, { recursive: true });
  });
});
