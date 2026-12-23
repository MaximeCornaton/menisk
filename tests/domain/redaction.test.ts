import { describe, expect, test } from "bun:test";
import { lineOf } from "../../src/app/line-of.ts";
import { hideLine } from "../../src/domain/redaction.ts";

/** Says what it was asked, so a test sees which value was hidden and that none was kept. */
const asked: string[] = [];
const digest = (value: string) => {
  asked.push(value);
  return `d${asked.length}`;
};

/**
 * Characters of a long word, and the milliseconds it may take. Measured on 23 Dec 2026: under 2 for a linear scan,
 * 350 and more for one that tries a header at every character, seconds for a cubic one.
 */
const LONG = 8000;
const AT_ONCE = 200;

const hide = (...command: string[]) => {
  asked.length = 0;
  return hideLine(lineOf(command), digest);
};
const shown = (...command: string[]) => hide(...command).raw.join(" ");

describe("what is hidden of a command line", () => {
  test.each([
    [["TOKEN=fake-abc", "npx", "tsc"], "TOKEN=#d1 npx tsc"],
    [["env", "A=1", "B=2", "npx", "tsc"], "env A=#d1 B=#d2 npx tsc"],
    [["--env=API_KEY=fake-key"], "--env=API_KEY=#d1"],
    [["_PRIVATE9=x"], "_PRIVATE9=#d1"],
    [["curl", "https://user:fake-pass@host/path"], "curl https://#d1@host/path"],
    [["git", "clone", "ssh://fake-token@host/r.git"], "git clone ssh://#d1@host/r.git"],
  ])("%j", (command, hidden) => {
    expect(shown(...command)).toBe(hidden);
  });

  test.each([
    [
      "an assignment of any case whose name says a secret",
      ["npm_config_token=fake-abc"],
      "npm_config_token=#d1",
    ],
    ["a mixed case name", ["MyToken=fake-abc"], "MyToken=#d1"],
    ["a password", ["db_password=fake-abc"], "db_password=#d1"],
    ["a long option with =", ["curl", "--token=fake-abc"], "curl --token=#d1"],
    [
      "a long option and its next word",
      ["curl", "--password", "fake-abc", "-v"],
      "curl --password #d1 -v",
    ],
    ["an api key option", ["tool", "--api-key", "fake-abc"], "tool --api-key #d1"],
    ["an auth option", ["tool", "--auth-token=fake-abc"], "tool --auth-token=#d1"],
    ["a secret option, in capitals", ["tool", "--SECRET", "fake-abc"], "tool --SECRET #d1"],
    [
      "an Authorization header with Bearer",
      ["curl", "-H", "Authorization: Bearer fake-abc"],
      "curl -H Authorization: Bearer #d1",
    ],
    [
      "an Authorization header without a scheme",
      ["curl", "-H", "authorization:fake-abc"],
      "curl -H authorization:#d1",
    ],
    ["an address of any case", ["curl", "HTTPS://user:fake-pass@host"], "curl HTTPS://#d1@host"],
    [
      "a password with an @ in it",
      ["curl", "https://user:fake@pass@host/x"],
      "curl https://#d1@host/x",
    ],
    ["a secret in a shell line", ["sh", "-c", "api_key=fake-abc true"], "sh -c api_key=#d1 true"],
    ["an option in a shell line", ["sh", "-c", "curl --token fake-abc"], "sh -c curl --token #d1"],
    [
      "a header in a shell line",
      ["sh", "-c", "curl -H 'Authorization: Bearer fake-abc'"],
      "sh -c curl -H 'Authorization: Bearer #d1'",
    ],
    [
      "a header of a scheme that is not listed",
      ["curl", "-H", "Authorization: ApiKey fake-abc", "u"],
      "curl -H Authorization: #d1 u",
    ],
    [
      "a header of parameters in quotes",
      ["curl", "-H", 'Authorization: Digest username="a", response="fake-abc"'],
      'curl -H Authorization: #d1"',
    ],
    [
      "a header in a shell line, up to the quote that closes it",
      ["sh", "-c", "curl -H 'Authorization: ApiKey fake-abc' host"],
      "sh -c curl -H 'Authorization: #d1' host",
    ],
    [
      "a header behind an option that says a secret",
      ["sh", "-c", "curl --auth-header 'Authorization: Bearer fake-abc'"],
      "sh -c curl --auth-header #d1 Bearer #d2'",
    ],
    ["a variable after a ;", ["sh", "-c", "cd a;TOKEN=fake-abc true"], "sh -c cd a;TOKEN=#d1 true"],
    ["a variable in quotes", ["sh", "-c", 'env "api_key=fake-abc"'], 'sh -c env "api_key=#d1'],
    ["a key header", ["curl", "-H", "X-Api-Key: fake-abc", "u"], "curl -H X-Api-Key: #d1 u"],
    ["a header of a token", ["curl", "-H", "Private-Token:fake-abc"], "curl -H Private-Token:#d1"],
    [
      "a header in lowercase, with its space",
      ["curl", "-H", "x-auth-token: fake-abc"],
      "curl -H x-auth-token: #d1",
    ],
    [
      "a header of a proxy",
      ["curl", "-H", "proxy-authorization:Basic fake-abc"],
      "curl -H proxy-authorization:Basic #d1",
    ],
    ["a header of one word", ["http", "u", "Apikey:fake-abc"], "http u Apikey:#d1"],
    [
      "a key header in a shell line",
      ["sh", "-c", "curl -H 'X-Api-Key: fake-abc' host"],
      "sh -c curl -H 'X-Api-Key: #d1' host",
    ],
    ["a variable of auth", ["oauth=fake-abc", "tsc"], "oauth=#d1 tsc"],
    ["a variable of authorization", ["authorisation=fake-abc"], "authorisation=#d1"],
    ["an option of auth", ["tool", "--authToken", "fake-abc"], "tool --authToken #d1"],
    ["a query of an address", ["curl", "host/p?token=fake-abc"], "curl host/p?token=#d1"],
    [
      "an address whose scheme follows a digit",
      ["x", "1https://fake-abc@host"],
      "x 1https://#d1@host",
    ],
  ])("%s", (_, command, hidden) => {
    expect(shown(...command)).toBe(hidden);
  });

  // A secret with a space in it, in a word that is not an option's value: the word may as well be a shell line.
  test("a value that holds a space, written in one word, is hidden up to the space", () => {
    expect(shown("tool", "--password=fake ab")).toBe("tool --password=#d1 ab");
  });

  // The hook reads every direct line: a long word costs its length, never its square.
  test.each([
    ["spaces", `a${" ".repeat(LONG)}b`],
    ["names that say a secret", "token".repeat(LONG / 5)],
    ["options", "--token".repeat(LONG / 7)],
    ["letters of a scheme", "x".repeat(LONG)],
    ["a header and spaces", `authorization:${" ".repeat(LONG)}`],
    ["parts of a header name", "X-Auth-".repeat(LONG / 7)],
    ["header names with no colon", "authorization".repeat(LONG / 13)],
  ])("a long word of %s is read at once", (_, word) => {
    const start = performance.now();
    hide("tool", word);
    expect(performance.now() - start).toBeLessThan(AT_ONCE);
  });

  test.each([
    ["a lowercase name that says nothing", ["name=abc", "npx", "tsc"]],
    ["a name behind a dash", ["a-TOKEN=abc"]],
    ["an empty value has nothing to hide", ["TOKEN=", "npx", "tsc"]],
    ["an option given an empty word", ["tool", "--token", ""]],
    ["an address with no user", ["curl", "https://host/path?a=b@c"]],
    ["a short option", ["mysql", "-p", "fake-abc"]],
    ["a script named after a secret", ["npm", "run", "auth:test"]],
    ["a script of tokens", ["pnpm", "tokens:build", "secret:scan"]],
    ["a script with a hyphen in its name", ["npm", "run", "auth-server:start"]],
    ["an image with a hyphen in its name", ["docker", "run", "my-auth-proxy:latest"]],
    ["an address of a host and a port", ["curl", "auth-host:8080"]],
    ["a message in lowercase", ["git", "commit", "-m", "auth: fix the login"]],
    ["an author", ["git", "log", "--author", "someone"]],
    ["authors", ["tool", "--authors", "someone", "author=someone"]],
    ["a header of an author", ["tool", "X-Author: someone"]],
    ["what xargs reads, after a secret option", ["xargs", "tool", "--token"]],
    ["a bare argument", ["tool", "fake-abc"]],
    ["an option that says nothing, with a value", ["tsc", "--project", "tsconfig.json"]],
    ["an option followed by another", ["tool", "--token", "--verbose"]],
    ["a text with none", ["npx", "tsc", "--noEmit"]],
  ])("%s: kept as it is, and the digest is never asked", (_, command) => {
    const line = hide(...command);
    expect(line.raw).toEqual(command);
    expect(line.words).toEqual(lineOf(command).words);
    expect(asked).toEqual([]);
  });

  test("the same value gives the same text, and the text gives the value nowhere", () => {
    const twice = hideLine(lineOf(["A=fake-same", "B=fake-same"]), (value) =>
      value.length.toString(),
    );
    expect(twice.raw.join(" ")).toBe("A=#9 B=#9");
    expect(twice.raw.join(" ")).not.toContain("fake-same");
  });

  // What a short variable says is inside a longer value: every part of both is hidden.
  test("a variable whose value starts another one leaves nothing of the other", () => {
    expect(shown("env", "N=1", "tool", "API_TOKEN=1fake-abc")).toBe("env N=#d1 tool API_TOKEN=#d2");
    expect(shown("env", "a=fake", "a=fake-abc", "tool")).toBe("env a=#d1 a=#d2 tool");
  });

  test("a value is asked of the digest once, wherever it is written", () => {
    hide("env", "A=fake-once", "tsc");
    expect(asked).toEqual(["fake-once"]);
  });
});

describe("a variable a wrapper gave the command, wherever the line writes it", () => {
  test.each([
    ["in a word of its own", ["env", "name=fake-abc", "tsc"], "env name=#d1 tsc"],
    ["after a plus", ["env", "path+=/x:fake", "tsc"], "env path+=#d1 tsc"],
    ["with an = in its value", ["env", "a=b=c", "tsc"], "env a=#d1 tsc"],
    ["in the word of env -S", ["env", "-S", "name=fake-abc npx tsc"], "env -S name=#d1 npx tsc"],
    ["glued to -S", ["env", "-Sname=fake-abc npx tsc"], "env -Sname=#d1 npx tsc"],
    [
      "in --split-string=",
      ["env", "--split-string=name=fake-abc npx tsc"],
      "env --split-string=name=#d1 npx tsc",
    ],
    [
      "a few in the word of env -S",
      ["env", "-S", "a=fake-a b=fake-b npx tsc"],
      "env -S a=#d1 b=#d2 npx tsc",
    ],
    ["a value that holds a space", ["env", "a=fake ab", "tsc"], "env a=#d1 tsc"],
  ])("%s", (_, command, hidden) => {
    expect(shown(...command)).toBe(hidden);
  });

  test("the task words and the variables are hidden as the raw line is", () => {
    const line = hide("env", "-S", "name=fake-abc npx tsc");
    expect(line.assignments).toEqual(["name=#d1"]);
    expect(line.words).toEqual(["npx", "tsc"]);
    expect(JSON.stringify(line)).not.toContain("fake-abc");
  });
});
