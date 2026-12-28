import { describe, expect, test } from "bun:test";
import { lineOf } from "../../src/app/line-of.ts";
import { hideLine } from "../../src/domain/redaction.ts";
import { ADDRESS, USER_PART } from "../../src/domain/secret-reader.ts";
import { CLEAR_FORMS, HIDDEN_FORMS, MARKER } from "../secret-forms.ts";
import { FAKE_DIGEST, NOWHERE, taskFor } from "../support.ts";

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

describe("what is hidden of a command line", () => {
  test.each(HIDDEN_FORMS)("$form", ({ command, hidden }) => {
    expect(shown(...command)).toBe(hidden);
    expect(JSON.stringify(hide(...command))).not.toContain(MARKER);
  });

  // The real program runs one form of each program: a system that reads its first word as an option says it back on stderr.
  test("each form starts with a program", () => {
    expect(HIDDEN_FORMS.filter(({ command }) => command[0]?.startsWith("-"))).toEqual([]);
  });

  // The rest of the rule, one row for each mark, each end of a value and each exception.
  test.each([
    ["a tab before the value", ["sh", "-c", "x --token\tfake"], "sh -c x --token\t#d1"],
    [
      "a CR and a line break after a backslash",
      ["sh", "-c", "x --token \\\r\n fake"],
      "sh -c x --token \\\r\n #d1",
    ],
    ["a no-break space after a header", ["tool", "x-token:\u00a0fake"], "tool x-token:\u00a0#d1"],
    ["a colon, a name quoted", ["tool", '{"password":fake}'], 'tool {"password":#d1'],
    [
      "a colon and a backslash",
      ["sh", "-c", 'x "{password:\\"fake\\"}"'],
      'sh -c x "{password:#d1',
    ],
    ["a ?=", ["make", "TOKEN ?= fake"], "make TOKEN ?= #d1"],
    ["a ??=", ["node", "-e", "token ??= 'fake'"], "node -e token ??= #d1"],
    ["a !==", ["node", "-e", "token !== 'fake'"], "node -e token !== #d1"],
    ["an index with nothing in it", ["sh", "-c", "tokens[]=fake"], "sh -c tokens[]=#d1"],
    ["two colons", ["tool", "auth::fake"], "tool auth::#d1"],
    [
      "a name that gives nothing, then one that gives",
      ["sh", "-c", "echo auth && x --password fake"],
      "sh -c echo auth && x --password #d1",
    ],
    [
      "a value that reads as a name and is no option",
      ["tool", "--password", "fake-token", "status"],
      "tool --password #d1 status",
    ],
    ["a > against a name", ["tool", 'x token">fake'], 'tool x token">#d1'],
    ["authorisation, lowercase", ["tool", "authorisation:fake"], "tool authorisation:#d1"],
    ["a colon that ends the argument", ["x", "password:", "fake"], "x password: #d1"],
    ["a variable glued to an option", ["cmake", "-DFOO=fake"], "cmake -DFOO=#d1"],
    ["a variable up to a blank", ["sh", "-c", "A=fake b"], "sh -c A=#d1 b"],
    ["a variable glued to an option of a digit", ["tool", "-4CONN=fake"], "tool -4CONN=#d1"],
    ["a user part and a value that touch", ["curl", "https://Token:@host"], "curl https://#d1"],
    [
      "a variable in a script, before a command",
      ["bash", "-c", "CI=1 npx tsc"],
      "bash -c CI=#d1 npx tsc",
    ],
    ["a variable that gives another", ["tool", "A=B=fake c"], "tool A=#d1 c"],
    [
      "a name env gives a value of two lines, given again in a script",
      ["env", "conn=one\nfake", "sh", "-c", "conn=fake x"],
      "env conn=#d1 sh -c conn=#d2 x",
    ],
    [
      "a user part before a secret",
      ["sh", "-c", "u https://u:fake-a@h token=fake-b"],
      "sh -c u https://#d1@h token=#d2",
    ],
    ["a user part inside a variable", ["x", "U=https://u:fake@h"], "x U=#d1"],
    ["a variable of env after an empty one", ["env", "B=", "a=fake", "tsc"], "env B= a=#d1 tsc"],
    ["an empty word after an option", ["tool", "--token", "", "fake"], "tool --token  fake"],
    [
      "a word a program takes, after a variable of env with nothing",
      ["env", "TOKEN=", "A=fake", "tsc"],
      "env TOKEN= A=#d1 tsc",
    ],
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
    "xTokenx",
  ])("%s says a secret", (name) => {
    expect(shown("tool", `--${name}`, "fake")).toBe(`tool --${name} #d1`);
  });

  test.each([
    ...["author", "authors", "bypass", "passes", "monkey", "sshkey", "keyapi", "name"],
    ...["pass-on-no-patterns", "pass.word", "pass_count"],
  ])("%s says none", (name) => {
    expect(shown("tool", `--${name}`, "value")).toBe(`tool --${name} value`);
  });

  test.each([
    ["a lowercase name that says nothing", ["name=abc", "npx", "tsc"]],
    ["an empty variable of env has nothing to hide", ["env", "TOKEN=", "npx", "tsc"]],
    ["an option given an empty word", ["tool", "--token", ""]],
    ["an address with no user", ["curl", "https://host/path?a=b@c"]],
    ["a word in capitals and a colon", ["git", "commit", "-m", "TODO: tidy"]],
    ["a short option", ["mysql", "-p", "fake-abc"]],
    ["a script named after a secret", ["npm", "run", "auth:test"]],
    ["a script of tokens", ["pnpm", "tokens:build", "secret:scan"]],
    ["a script with authorization before its end", ["npm", "run", "authorization.test:unit"]],
    ["a script with a hyphen in its name", ["npm", "run", "auth-server:start"]],
    ["an image with a hyphen in its name", ["docker", "run", "my-auth-proxy:latest"]],
    ["an address of a host and a port", ["curl", "auth-host:8080"]],
    ["a file of a commit", ["git", "show", "HEAD:src/Token.ts"]],
    ["a port mapping", ["docker", "run", "-p", "8080:auth:80", "img"]],
    ["a folder named after a secret", ["sh", "-c", "cd packages/auth && npx tsc"]],
    [
      "tests named after a secret",
      ["sh", "-c", "npx vitest run src/token.test.ts && npm run lint"],
    ],
    ["a redirection after a name", ["sh", "-c", 'vitest -t "auth > refuses"']],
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
    ["an address of no user, across two arguments", ["rsync", "https://host", "me@h"]],
    ["a command that says auth", ["gh", "auth", "status"]],
    ["what parallel reads", ["parallel", "-j1", "t", "--token", ":::", "a"]],
    ["the files parallel reads", ["parallel", "-j1", "t", "--token", "::::", "a"]],
    ["the file find gives", ["find", ".", "-exec", "t", "--token", "{}", "+"]],
    ["the end of a clause of find", ["find", ".", "-exec", "t", "--token", ";"]],
    ["the placeholder of Menisk", ["tool", "--token", "$(xargs)"]],
  ])("%s: kept as it is, and the digest is never asked", (_, command) => {
    const line = hide(...command);
    expect(line.raw).toEqual(command);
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
  const taskOf = (command: string[]) => taskFor(command, NOWHERE).text;

  test.each(HIDDEN_FORMS)("$form", ({ command }) => {
    const task = taskOf(command);
    expect(task).not.toContain(MARKER);
    expect(taskOf([...command, "plain"])).not.toBe(task);
    expect(taskOf(command.map((word) => word.replaceAll(MARKER, `${MARKER}-other`)))).not.toBe(
      task,
    );
  });

  test("the task is the line as written, a wrapper and all, with what is hidden replaced", () => {
    expect(taskOf(["env", "-S", "name=fake-abc npx tsc"])).toBe(
      JSON.stringify([null, "/", "env", "-S", "name=#000000000008 npx tsc"]),
    );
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
/** The best of this many reads of each line: the machine is shared, and the first ones wait for the compiler. */
const READS = 9;
/**
 * A line that still seems too long is read up to this many times: what disturbs a read only adds to it, so the best of
 * more comes nearer to the truth, which for a reader that goes back stays above the limit.
 */
const MOST_READS = 36;
const MICROSECONDS_IN_A_MILLISECOND = 1000;
// A cost is judged by its ratio of processor times, never by the clock.
const VARIABLES = 10_000;
const FEWER = 4;

/**
 * The processor time of what the hook does with a line, from its words to the hidden line: the clock of a loaded machine
 * would also count what the others did meanwhile.
 */
function readTime(command: readonly string[]): number {
  const before = process.cpuUsage();
  hideLine(lineOf(command), FAKE_DIGEST);
  const { user, system } = process.cpuUsage(before);
  return (user + system) / MICROSECONDS_IN_A_MILLISECOND;
}

/** How many times longer the long line takes than the short one. The two are read in turn. */
function costRatio(short: string[], long: string[]): number {
  let bestShort = Number.POSITIVE_INFINITY;
  let bestLong = Number.POSITIVE_INFINITY;
  let ratio = Number.POSITIVE_INFINITY;
  for (let read = 0; read < READS || (ratio >= AT_MOST && read < MOST_READS); read++) {
    bestShort = Math.min(bestShort, readTime(short));
    bestLong = Math.min(bestLong, readTime(long));
    ratio = Math.max(bestLong, NOISE) / Math.max(bestShort, NOISE);
  }
  return ratio;
}

const filled = (piece: string, length: number) => piece.repeat(Math.ceil(length / piece.length));
const words = (piece: string, length: number) => filled(piece, length).split(" ");

// An engine of patterns that gives up on a long repetition would answer no match, and leave the secret in clear.
describe("a very long line hides what a short one hides", () => {
  /** Past the turns after which the engine of Bun gives up a repeated group. */
  const TURNS = 2_000_000;
  /** Past the arguments one call takes: about 638,000 on Bun. */
  const VARIABLES_IN_ONE = 700_000;
  const VERY_LONG: Record<string, string> = {
    "spaces after an option": `--token${" ".repeat(TURNS)}${MARKER}`,
    "spaces around an =": `token${" ".repeat(TURNS)}= ${MARKER}`,
    "spaces after an =": `token =${" ".repeat(TURNS)}${MARKER}`,
    "closers after a name": `token${")".repeat(TURNS)}=${MARKER}`,
    "a long mark": `token ${"=".repeat(TURNS)} ${MARKER}`,
    "broken lines": `--token ${"\\\n".repeat(TURNS)}${MARKER}`,
    "a long variable": `T=${"a".repeat(TURNS)}${MARKER}`,
    "a long user part": `https://${"a".repeat(TURNS)}${MARKER}@h`,
    "many variables": `${"T=x ".repeat(VARIABLES_IN_ONE)}T=${MARKER}`,
  };

  test.each(Object.entries(VERY_LONG))("with %s", (_, text) => {
    expect(hideLine(lineOf(["sh", "-c", text]), FAKE_DIGEST).raw.join(" ")).not.toContain(MARKER);
  });
});

// The hook reads every direct line: a long one costs its length, never its square.
describe("the cost of reading a line", () => {
  const LINES: Record<string, (length: number) => string[]> = {
    "plain words": (length) => ["tool", ...words("a ", length)],
    "one long name": (length) => ["tool", filled("token", length)],
    "names and nothing": (length) => ["tool", filled("a.", length)],
    "names that say a secret and give nothing": (length) => ["tool", filled("auth:a ", length)],
    "blanks after a name": (length) => ["tool", `token${" ".repeat(length)}b`],
    "names before an =": (length) => ["tool", filled("T ", length)],
    "empty variables": (length) => ["tool", filled("T= ", length)],
    "variables in one text": (length) => ["sh", "-c", filled("T=x ", length)],
    "variables that give each other": (length) => ["tool", filled("T=", length)],
    "values in the next argument": (length) => words("--token x ", length),
    "variables, an argument each": (length) => words("T=x ", length),
    backslashes: (length) => ["tool", `token${"\\".repeat(length)}`],
    "one address": (length) => ["tool", `://${filled("a@", length)}`],
    "addresses, one after the other": (length) => ["tool", filled("://a:b", length)],
    "nested env": (length) => [...words("env ", length), "tsc"],
    "nested nice": (length) => [...words("nice ", length), "tsc"],
    "nested env with variables": (length) => [...words("env A=1 ", length), "tsc"],
    "variables of env": (length) => ["env", ...words("a=x ", length), "tsc"],
  };

  test.each(Object.entries(LINES))("of %s grows with its length", (_, line) => {
    expect(costRatio(line(SHORT), line(LONG))).toBeLessThan(AT_MOST);
  });

  test("of the variables env splits grows with their number", () => {
    const line = (count: number) => [
      "env",
      "-S",
      Array.from({ length: count }, (_, at) => `v${at}=x`).join(" "),
      ...Array.from({ length: count }, (_, at) => `w${at}`),
    ];
    expect(costRatio(line(VARIABLES / FEWER), line(VARIABLES))).toBeLessThan(AT_MOST);
  });
});

/** A pattern with each escape and each class reduced to one plain character: what is left is how it is built. */
const builtAs = ({ source }: RegExp) =>
  source.replaceAll(/\\./g, "c").replaceAll(/\[[^\]]*\]/g, "c");
const repetitions = (pattern: RegExp) => builtAs(pattern).match(/[*+]|\{\d+,\d*\}/g)?.length ?? 0;
const repeatsAGroup = (pattern: RegExp) => /\)[*+{]/.test(builtAs(pattern));

// A line of bare `://` is read in a few milliseconds, too little for the ratio of two such times to say anything. A
// heavier line of addresses is timed above; how the two patterns of an address are built is held here, with no time.
describe("the cost of reading a line of addresses grows with its length", () => {
  test("an address is found as it is written, with nothing repeated", () => {
    expect(repetitions(ADDRESS)).toBe(0);
  });

  test("the user part is tried at one place, with one run of one class and no repeated group", () => {
    expect(USER_PART.sticky).toBe(true);
    expect(repetitions(USER_PART)).toBe(1);
    expect(repeatsAGroup(USER_PART)).toBe(false);
  });

  test("a user part stops at a /, which every address holds, so no two tries read the same", () => {
    expect("://".match(ADDRESS)?.join("")).toContain("/");
    USER_PART.lastIndex = 0;
    expect(USER_PART.test("a/b@")).toBe(false);
  });
});
