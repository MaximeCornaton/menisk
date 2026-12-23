import { describe, expect, test } from "bun:test";
import { redact, redactAssignment } from "../../src/domain/redaction.ts";

/** Says what it was asked, so a test sees which value was hidden and that none was kept. */
const asked: string[] = [];
const digest = (value: string) => {
  asked.push(value);
  return `d${asked.length}`;
};

describe("what is hidden of a text", () => {
  test.each([
    ["TOKEN=fake-abc npx tsc", "TOKEN=#d1 npx tsc"],
    ["env A=1 B=2 npx tsc", "env A=#d1 B=#d2 npx tsc"],
    ["--env=API_KEY=fake-key", "--env=API_KEY=#d1"],
    ["_PRIVATE9=x", "_PRIVATE9=#d1"],
    ["curl https://user:fake-pass@host/path", "curl https://#d1@host/path"],
    ["git clone ssh://fake-token@host/r.git", "git clone ssh://#d1@host/r.git"],
  ])("%s", (text, hidden) => {
    asked.length = 0;
    expect(redact(text, digest)).toBe(hidden);
  });

  test.each([
    ["a lowercase name is not a name this rule knows", "npm_config_token=abc npx tsc"],
    ["a name inside a word is not at its start", "xTOKEN=abc"],
    ["an empty value has nothing to hide", "TOKEN= npx tsc"],
    ["an address with no user", "curl https://host/path?a=b@c"],
    ["a text with none", "npx tsc --noEmit"],
  ])("%s: kept as it is, and the digest is never asked", (_, text) => {
    asked.length = 0;
    expect(redact(text, digest)).toBe(text);
    expect(asked).toEqual([]);
  });

  test("the same value gives the same text, and the text gives the value nowhere", () => {
    const twice = redact("A=fake-same B=fake-same", (value) => value.length.toString());
    expect(twice).toBe("A=#9 B=#9");
    expect(twice).not.toContain("fake-same");
  });
});

describe("a variable a wrapper gave the command, by its own parse", () => {
  test.each([
    ["npm_config_token=fake-abc", "npm_config_token=#d1"],
    ["PATH+=/x:fake", "PATH+=#d1"],
    ["A=b=c", "A=#d1"],
  ])("%s", (word, hidden) => {
    asked.length = 0;
    expect(redactAssignment(word, digest)).toBe(hidden);
    expect(asked).toHaveLength(1);
  });

  test("a word with no value, or no variable, stays", () => {
    asked.length = 0;
    expect(redactAssignment("A=", digest)).toBe("A=");
    expect(redactAssignment("tsc", digest)).toBe("tsc");
    expect(asked).toEqual([]);
  });
});
