import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FIELDS, parseRules, RulesFileError, readRules } from "../../src/adapters/rules-file.ts";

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
    ['rule 1: "class" must be a text, and not "other"', { ...RULE, class: "other" }],
    ['rule 1: "class" must be a text, and not "other"', { ...RULE, class: "" }],
    ['rule 1: "refused" must be always or unless-allowed', { ...RULE, refused: true }],
    ['rule 1: "time" is not a field of a rule', { ...RULE, time: 3 }],
    ["rule 1: must be an object", "tsc"],
  ])("%s", (message, rule) => {
    expect(() => parse(rule)).toThrow(message);
  });

  test("a rule is its fields as their readers give them, none dropped and none added", () => {
    const full = {
      ...RULE,
      onlyFiles: "x$",
      repositoryHas: "apps/a",
      folder: "a/$",
      refused: "always",
    };
    expect(Object.keys(full).toSorted()).toEqual(Object.keys(FIELDS).toSorted());
    const rule = new Map(Object.entries(parse(full).rules[0] ?? {}));
    expect([...rule.keys()].toSorted()).toEqual(Object.keys(FIELDS).toSorted());
    const written = new Map(Object.entries(full));
    for (const [name, { read }] of Object.entries(FIELDS))
      expect(rule.get(name)).toEqual(read(written.get(name)));
  });

  test("the first error in the order of the table is the one told", () => {
    const valid = {
      ...RULE,
      onlyFiles: "x$",
      repositoryHas: "apps/a",
      folder: "a/$",
      refused: "always",
    };
    const names = Object.keys(FIELDS);
    expect(names.toSorted()).toEqual(Object.keys(valid).toSorted());
    names.forEach((name, index) => {
      const wrong = Object.fromEntries(names.slice(index).map((later) => [later, {}]));
      expect(() => parse({ ...valid, ...wrong })).toThrow(`"${name}" must be`);
    });
  });

  test("what the machine puts before a command, menisk run when the file does not say", () => {
    expect(parse().caller).toBe("menisk run --");
    expect(parseRules('{"caller": "/tools/heavy.sh", "rules": []}').caller).toBe("/tools/heavy.sh");
    expect(() => parseRules('{"caller": 3, "rules": []}')).toThrow('"caller" must be a text');
  });

  test.each(["{", "[]", '{"caller": 3, "rules": []}', '{"rules": ["tsc"]}'])(
    "every refusal of the file is one kind of error: %s",
    (content) => {
      expect(() => parseRules(content)).toThrow(RulesFileError);
    },
  );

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
