import { describe, expect, test } from "bun:test";
import { lineOf } from "../../src/app/line-of.ts";
import type { NormalLine } from "../../src/domain/command-line.ts";
import { hideLine } from "../../src/domain/redaction.ts";
import { CLEAR_FORMS, HIDDEN_FORMS, MARKER } from "../secret-forms.ts";
import { FAKE_DIGEST, taskFor } from "../support.ts";

/** Says what it was asked, so a test sees which value was hidden and that none was kept. */
const asked: string[] = [];
const digest = (value: string) => {
  asked.push(value);
  return `d${asked.length}`;
};

const hide = (...command: string[]) => {
  asked.length = 0;
  return hideLine(lineOf(command), digest);
};
const shown = (...command: string[]) => hide(...command).raw.join(" ");

/** Where the tasks of this file run. */
const HERE = { repository: undefined, folder: "/" };

describe("what is hidden of a command line", () => {
  test.each(HIDDEN_FORMS)("$form", ({ command, hidden }) => {
    expect(shown(...command)).toBe(hidden);
    expect(JSON.stringify(hide(...command))).not.toContain(MARKER);
  });

  // The rest of the rule, one row for each separator, each end of a value and each exception.
  test.each([
    ["a tab before the value", ["sh", "-c", "x --token\tfake"], "sh -c x --token\t#d1"],
    ["a colon, a name quoted", ["tool", '{"password":fake}'], 'tool {"password":#d1'],
    [
      "a quote on the name alone",
      ["sh", "-c", 'x "--token" fake host'],
      'sh -c x "--token" #d1 host',
    ],
    [
      "a value up to an escaped quote",
      ["sh", "-c", 'echo "\\"password=fake fake-b\\" tail"'],
      'sh -c echo "\\"password=#d1\\" tail"',
    ],
    [
      "an escaped quote inside a quoted value",
      ["sh", "-c", 'x "TOKEN=a\\"fake b" t'],
      'sh -c x "TOKEN=#d1" t',
    ],
    [
      "a quoted value that ends in a backslash",
      ["sh", "-c", "x 'TOKEN=fake\\' t"],
      "sh -c x 'TOKEN=#d1' t",
    ],
    [
      "a name inside a word of a program",
      ["tool", "see token=fake then"],
      "tool see token=#d1 then",
    ],
    [
      "the text of a shell with options",
      ["bash", "-lc", "TOKEN=fake tsc"],
      "bash -lc TOKEN=#d1 tsc",
    ],
    ["a -c of no shell", ["npx", "-c", "TOKEN=a fake"], "npx -c TOKEN=#d1"],
    ["a variable glued to an option", ["cmake", "-DFOO=fake"], "cmake -DFOO=#d1"],
  ])("%s", (_, command, hidden) => {
    expect(shown(...command)).toBe(hidden);
  });

  test.each([
    "token",
    "secret",
    "passwd",
    "password",
    "passphrase",
    "pwd",
    "credential",
    "auth",
    "authorise",
    "authorization",
    "apikey",
    "api-key",
    "api_key",
    "api.key",
    "privatekey",
    "private-key",
    "accesskey",
    "access_key",
    "pass",
    "db-pass",
    "pass.word",
    "xTokenx",
  ])("%s says a secret", (name) => {
    expect(shown("tool", `--${name}`, "fake")).toBe(`tool --${name} #d1`);
  });

  test.each(["author", "authors", "bypass", "passes", "monkey", "sshkey", "keyapi", "name"])(
    "%s says none",
    (name) => {
      expect(shown("tool", `--${name}`, "value")).toBe(`tool --${name} value`);
    },
  );

  test.each([
    ["a lowercase name that says nothing", ["name=abc", "npx", "tsc"]],
    ["an empty value has nothing to hide", ["TOKEN=", "npx", "tsc"]],
    ["an option given an empty word", ["tool", "--token", ""]],
    ["an address with no user", ["curl", "https://host/path?a=b@c"]],
    ["a word in capitals and a colon", ["git", "commit", "-m", "TODO: tidy"]],
    ["a short option", ["mysql", "-p", "fake-abc"]],
    ["a script named after a secret", ["npm", "run", "auth:test"]],
    ["a script of tokens", ["pnpm", "tokens:build", "secret:scan"]],
    ["a script with a hyphen in its name", ["npm", "run", "auth-server:start"]],
    ["an image with a hyphen in its name", ["docker", "run", "my-auth-proxy:latest"]],
    ["an address of a host and a port", ["curl", "auth-host:8080"]],
    ["a commit of a scope", ["git", "commit", "-m", "fix(auth): the login"]],
    ["an author", ["git", "log", "--author", "someone"]],
    ["authors", ["tool", "--authors", "someone", "author=someone"]],
    ["a header of an author", ["tool", "X-Author: someone"]],
    ["what xargs reads, after a secret option", ["xargs", "tool", "--token"]],
    ["a bare argument", ["tool", "fake-abc"]],
    ["an option that says nothing, with a value", ["tsc", "--project", "tsconfig.json"]],
    ["an option followed by another", ["tool", "--token", "--verbose"]],
    ["a text with none", ["npx", "tsc", "--noEmit"]],
    ["an address of no user, before a ?", ["curl", "https://host?to=a@b"]],
    ["an address of no user, before a #", ["curl", "https://host#a@b"]],
    ["an address of no user, before a space", ["echo", "https://host then a@b"]],
    ["an address of no user, before a quote", ["echo", 'https://host"a@b']],
    ["an address of a scheme that says a secret", ["open", "Token://host/x"]],
    ["an = with a space before and none after", ["tool", "token =value"]],
    ["a command that says auth", ["gh", "auth", "status"]],
    [
      "a variable glued to an option, and no value after it",
      ["env", "-uGITHUB_TOKEN", "npx", "tsc"],
    ],
    ["a variable handed to a container", ["docker", "run", "-eGITHUB_TOKEN", "img"]],
    ["what parallel reads", ["parallel", "-j1", "t", "--token", ":::", "a"]],
    ["the files parallel reads", ["parallel", "-j1", "t", "--token", "::::", "a"]],
    ["the file find gives", ["find", ".", "-exec", "t", "--token", "{}", "+"]],
    ["the end of a clause of find", ["find", ".", "-exec", "t", "--token", ";"]],
    ["the end of a clause of all files", ["sh", "-c", "find . -exec t --token + x"]],
    ["the placeholder of Menisk", ["tool", "--token", "$(xargs)"]],
  ])("%s: kept as it is, and the digest is never asked", (_, command) => {
    const line = hide(...command);
    expect(line.raw).toEqual(command);
    expect(line.words).toEqual(lineOf(command).words);
    expect(asked).toEqual([]);
  });

  test.each(CLEAR_FORMS)("stays in clear, as the docs say: $form", ({ command }) => {
    expect(shown(...command)).toContain(MARKER);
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

// A task names one command: its secrets hidden, and still apart from another by a plain word or by a secret.
describe("the task of a line with a secret", () => {
  const taskOf = (command: string[]) => taskFor(command, HERE).text;

  test.each(HIDDEN_FORMS)("$form", ({ command }) => {
    const task = taskOf(command);
    expect(task).not.toContain(MARKER);
    expect(taskOf([...command, "plain"])).not.toBe(task);
    expect(taskOf(command.map((word) => word.replaceAll(MARKER, `${MARKER}-other`)))).not.toBe(
      task,
    );
  });

  test("the words and the variables are read from the hidden line", () => {
    const line = hideLine(lineOf(["env", "-S", "name=fake-abc npx tsc"]), FAKE_DIGEST);
    expect(line.assignments).toEqual(["name=#000000000008"]);
    expect(line.words).toEqual(["npx", "tsc"]);
  });
});

/** Characters of the short and of the long line of a cost. */
const SHORT = 100_000;
const LONG = 400_000;
/**
 * How many times longer the long line may take: four times the characters are four times the work of a reader that
 * reads each once, and sixteen times that of one that goes back.
 */
const AT_MOST = 9;
/** Milliseconds under which a time is noise, so that a ratio of two such times says nothing. */
const NOISE = 2;
/** The best of this many reads of each line: the machine is shared. */
const READS = 9;
const VARIABLES = 10_000;
const FEWER = 4;

function readTime(line: NormalLine): number {
  const start = performance.now();
  hideLine(line, FAKE_DIGEST);
  return performance.now() - start;
}

/** How many times longer the long line takes than the short one. The two are read in turn, so load slows both. */
function costRatio(short: string[], long: string[]): number {
  const lines = [lineOf(short), lineOf(long)] as const;
  let bestShort = Number.POSITIVE_INFINITY;
  let bestLong = Number.POSITIVE_INFINITY;
  for (let read = 0; read < READS; read++) {
    bestShort = Math.min(bestShort, readTime(lines[0]));
    bestLong = Math.min(bestLong, readTime(lines[1]));
  }
  return Math.max(bestLong, NOISE) / Math.max(bestShort, NOISE);
}

const filled = (piece: string, length: number) => piece.repeat(Math.ceil(length / piece.length));

// An engine of patterns that gives up on a long repetition would answer no match, and leave the secret in clear.
describe("a very long line hides what a short one hides", () => {
  /** Past the turns after which the engine of Bun gives up a repeated group. */
  const TURNS = 2_000_000;
  const VERY_LONG: Record<string, string> = {
    "spaces after an option": `--token${" ".repeat(TURNS)}${MARKER}`,
    "spaces around an =": `token${" ".repeat(TURNS)}= ${MARKER}`,
    "spaces after an =": `token =${" ".repeat(TURNS)}${MARKER}`,
    "spaces after a colon": `token:${" ".repeat(TURNS)}${MARKER}`,
    "broken lines": `--token ${"\\\n".repeat(TURNS)}${MARKER}`,
    "a double quoted value": `T="${"a".repeat(TURNS)}${MARKER}"`,
    "escapes in a quoted value": `T="${'\\"'.repeat(TURNS)}${MARKER}"`,
    "quoted pieces": `T=${"'a'".repeat(TURNS)}${MARKER}`,
    "a value up to a quote": `"T=${"\\a".repeat(TURNS)}${MARKER}"`,
    "a value up to an escaped quote": `\\"T=${"\\a".repeat(TURNS)}${MARKER}\\"`,
    "a value up to an escaped single quote": `\\'T=${"\\a".repeat(TURNS)}${MARKER}\\'`,
  };

  test.each(Object.entries(VERY_LONG))("with %s", (_, text) => {
    expect(hideLine(lineOf(["sh", "-c", text]), FAKE_DIGEST).raw.join(" ")).not.toContain(MARKER);
  });
});

// The hook reads every direct line: a long one costs its length, never its square.
describe("the cost of reading a line", () => {
  const LINES: Record<string, (length: number) => string[]> = {
    "plain words": (length) => ["tool", ..."a ".repeat(length / 2).split(" ")],
    "one long name": (length) => ["tool", filled("token", length)],
    "names and nothing": (length) => ["tool", filled("a.", length)],
    spaces: (length) => ["tool", `token${" ".repeat(length)}b`],
    "spaces before an =": (length) => ["tool", filled("T ", length)],
    "empty values": (length) => ["tool", filled("T= ", length)],
    "values after a gap": (length) => ["sh", "-c", filled("--token x ", length)],
    "values in the next word": (length) => filled("--token x ", length).split(" "),
    "values to the end of a word": (length) => filled("T=x ", length).split(" "),
    "values after a colon": (length) => filled("X-Token:x ", length).split(" "),
    "shell words": (length) => ["sh", "-c", filled("T=x ", length)],
    "quoted values": (length) => ["sh", "-c", `T="${filled("a b ", length)}`],
    "escapes in quotes": (length) => ["sh", "-c", `T="${filled('\\"', length)}`],
    "values up to a quote": (length) => ["sh", "-c", filled("'T=x' ", length)],
    "quoted names and no closing quote": (length) => filled("'T=x ", length).split(" "),
    backslashes: (length) => ["tool", `token${"\\".repeat(length)}`],
    "broken lines": (length) => ["sh", "-c", `--token${"\\\n".repeat(length / 2)}`],
    "addresses with no user": (length) => ["tool", filled("://", length)],
    "one address": (length) => ["tool", `://${filled("a@", length)}`],
    "options glued": (length) => ["env", "-S", filled("-S", length)],
  };

  test.each(Object.entries(LINES))("of %s grows with its length", (_, line) => {
    expect(costRatio(line(SHORT), line(LONG))).toBeLessThan(AT_MOST);
  });

  test("of variables grows with their number", () => {
    const line = (count: number) => [
      "env",
      "-S",
      Array.from({ length: count }, (_, at) => `v${at}=x`).join(" "),
      ...Array.from({ length: count }, (_, at) => `w${at}`),
    ];
    expect(costRatio(line(VARIABLES / FEWER), line(VARIABLES))).toBeLessThan(AT_MOST);
  });
});
