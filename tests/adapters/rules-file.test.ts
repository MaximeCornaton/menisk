import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRules } from "../../src/adapters/rules-file.ts";
import { RulesFileError } from "../../src/adapters/rules-file-error.ts";
import { FIELDS, parseRules } from "../../src/adapters/rules-format.ts";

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
    // None is written: the one who writes a reason works it out.
    expect(parse().caller).toBeUndefined();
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
  test("no file, no rule", async () => {
    expect(await readRules("/nowhere/rules.json")).toEqual({ rules: [], caller: undefined });
  });

  const NOTHING_THERE: Record<string, (folder: string) => string> = {
    "a folder that loops": (folder) => {
      symlinkSync(join(folder, "loop"), join(folder, "loop"));
      return join(folder, "loop", "rules.json");
    },
    "a folder that is a file": (folder) => {
      writeFileSync(join(folder, "file"), "");
      return join(folder, "file", "rules.json");
    },
  };
  test.each(Object.entries(NOTHING_THERE))("in %s, no rule", async (_, lay) => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    expect(await readRules(lay(folder))).toEqual({ rules: [], caller: undefined });
    rmSync(folder, { recursive: true });
  });

  test.each([
    ["a link that goes round", "rules.json", "ELOOP"],
    ["a link that leads nowhere", "nowhere", "ENOENT"],
  ])("%s is a file that cannot be read", async (_, target, code) => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const path = join(folder, "rules.json");
    symlinkSync(join(folder, target), path);
    await expect(readRules(path)).rejects.toThrow(
      new RulesFileError(`${path} cannot be read (${code})`),
    );
    rmSync(folder, { recursive: true });
  });

  test("an error names the file", async () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const path = join(folder, "rules.json");
    writeFileSync(path, "{");
    await expect(readRules(path)).rejects.toThrow(RulesFileError);
    await expect(readRules(path)).rejects.toThrow(path);
    rmSync(folder, { recursive: true });
  });
});
