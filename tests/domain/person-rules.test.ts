import { describe, expect, test } from "bun:test";
import { commandWords, refusalsOf, speakingOf, unqueued } from "../../src/domain/person-rules.ts";
import { type SimpleCommand, simpleCommands } from "../../src/domain/shell-line.ts";

const commandsOf = (line: string): SimpleCommand[] => simpleCommands(line, "/here");

const last = (line: string): SimpleCommand => {
  const command = commandsOf(line).at(-1);
  if (!command) throw new Error(`no command in ${line}`);
  return command;
};

const speaks = (pattern: string, line: string) =>
  speakingOf(refusalsOf(pattern, "f"))(last(line)).length > 0;

describe("a rule", () => {
  test.each(["*", "", "  ", "* *", "''"])("without any literal is not kept: %p", (pattern) => {
    expect(refusalsOf(pattern, "f")).toEqual([]);
  });

  test("keeps the text the person wrote and the file", () => {
    expect(refusalsOf("npm  'x':*", "f")).toEqual([{ pattern: "npm  'x':*", source: "f" }]);
  });
});

describe("whether a rule may speak of a command", () => {
  test.each([
    ["npm test", "npm test"],
    ["npm test", "npm test --force"],
    ["npm run build:*", "npm run build"],
    ["npm run build*", "npm run build:docs"],
    ["npm run build", "(npm run build)"],
    ["npm run build > /dev/null", "npm run build > /dev/null"],
    ["npm run build", "npm >log run build"],
    ["npm run build | tail*", "npm run build|tail -1"],
    ["npm run build | tail*", "cd x && npm run build | tail -1"],
    // A rule starts at any word: no list of what may stand before a program is needed.
    ["npm root", "sudo -n npm root"],
    ["npm root", "setsid npm root"],
    ["npm root", "watch npm root"],
    ["npm root", "ionice -c3 npm root"],
    ["npm root", "flock /tmp/lock npm root"],
    ["npm root", "chrt 1 npm root"],
    ["npm root", "nocorrect npm root"],
    ["npm root", "A[0]=1 npm root"],
    ["test", "npm test"],
    ["npm root", "cat x | npm root"],
    ["npm root", "setsid menisk run -- npm root"],
    ["npm root", "menisk run -- sudo npm root"],
    // The commands of a pipeline after the first keep all their words.
    ["a | timeout *", "a 2>&1 | timeout 5 tail -1"],
    ["a | xargs *", "a|xargs echo"],
    ["a | FOO=1 tail*", "a 2>&1 | FOO=1 tail -1"],
    // `|&` is a pipe.
    ["a |& tail*", "a 2>/dev/null |& tail -1"],
    ["a |& tail*", "a|&tail -1"],
    ["a | tail*", "a |& tail -1"],
    // The descriptor of a redirection is no word of the command.
    ["a | tail*", "a 10>log | tail -1"],
    ["a | tail*", "a 10>&1 | tail -1"],
    ["a | tail*", "a {fd}>log | tail -1"],
    // A rule and a command are read as the same text.
    ["a b c", "a   b\tc"],
    ["a   b\tc", "a b c"],
    ["a b", "a \\\nb"],
    ["echo a b c\\;", `echo 'a' "b" c\\;`],
    ["echo 'a' *", "echo a b"],
    ["echo \\* x", "echo \\* x"],
    ["npm run:*", "npm run build"],
    ["npm run a:b", "npm run a:b"],
    ["env B=2 npm *", "A=1 env B=2 npm test"],
    ["timeout 9 npm *", "nice -n 5 timeout 9 npm test"],
    ["npm test", "noglob npm test"],
    ["npm test", "noglob menisk run -- npm test"],
    ["echo \\*", "echo *x"],
    ["npm *", "npm test"],
    ["* --force", "npm test --force"],
    ["npm * x * y", "npm a x b y"],
    ["npm test *", "npm test"],
    ["npm test", "A=1 npm test"],
    ["A=1 npm *", "A=1 npm test"],
    ["npm test", "time npm test"],
    ["npm test", "timeout 5 npm test"],
    ["timeout *", "timeout 5 npm test"],
    ["npm test", "nice -n 5 env B=2 npm test"],
    ["npm test", "/usr/local/bin/npm test"],
    ["/usr/local/bin/npm *", "/usr/local/bin/npm test"],
    ["npm test", "xargs npm test"],
    ["npm * | tail*", "npm a | tail -1"],
    ["a | b | c", "a | b | c"],
    ["a | b", "a |\nb"],
    ["npm test", "npm test 2>&1"],
    ["npm test > log", "npm test > log"],
    ["npm test", "menisk run -- npm test"],
    ["npm test", "menisk run --cost 2 --fresh -- npm test"],
    ["npm test", "/opt/bin/menisk run -- npm test"],
    ["npm test", "menisk run -- menisk run -- npm test"],
    ["npm * | tail*", "menisk run -- npm a | tail -1"],
    ["A=1 npm test", "A=1 menisk run -- npm test"],
    ["time npm test", "time menisk run -- npm test"],
    ["menisk status", "menisk status"],
  ])("%p speaks of %p", (pattern, line) => {
    expect(speaks(pattern, line)).toBe(true);
  });

  test.each([
    ["npm test", "npm run test"],
    ["npm test *", "npm testing"],
    ["vi", "vitest run"],
    ["npm * --force", "npm test --force-exit"],
    ["npm run build", "npm run build:docs"],
    ["npm test | tail", "npm test | tailor"],
    ["npm test", "cargo test npm"],
    ["est", "npm test"],
    ["npm run:*", "npm running"],
    ["npm run a:b", "npm run a b"],
    ["npm y * x", "npm x y"],
    ["npm * x * x", "npm a x"],
    ["npm a && npm b", "npm a && npm b"],
    ["npm a ; npm b", "npm a; npm b"],
    ["a | b", "a || b"],
    ["menisk run -- npm *", "menisk run -- npm test"],
  ])("%p does not speak of %p", (pattern, line) => {
    expect(speaks(pattern, line)).toBe(false);
  });

  test("a program inside one word is read as its words", () => {
    expect(speaks("npx jest", "env -S 'npx jest'")).toBe(true);
  });

  // The pipeline as typed reads `>o|`, where the rule ends a word after `>o`.
  test("a command is asked alone too, its redirection glued to the next operator", () => {
    const [first] = commandsOf("npm root >o|tail -1");
    expect(first && speakingOf(refusalsOf("npm root >o", "f"))(first)).toHaveLength(1);
  });

  test("each pipeline is answered for itself", () => {
    const speaking = speakingOf(refusalsOf("npm root | tail*", "f"));
    expect(commandsOf("npm x; npm root | tail -1").map((one) => speaking(one).length)).toEqual([
      0, 1, 1,
    ]);
  });
});

describe("the queued form", () => {
  const without = (line: string) => commandWords(unqueued(last(line).stage)).join(" ");

  test.each([
    ["menisk run -- npm test", "npm test"],
    ["menisk run --cost 2 -- npm test", "npm test"],
    ["nice menisk run -- npm test", "nice npm test"],
    ["setsid menisk run -- npm test", "setsid npm test"],
    ["menisk run -- menisk run -- npm test", "npm test"],
  ])("%p runs %p", (line, run) => {
    expect(without(line)).toBe(run);
  });

  test.each([
    "npm test",
    "menisk status",
    "menisk run npm test",
    "other run -- npm test",
    "menisk wait -- npm test",
  ])("is not in %p, whose stage is left as it is", (line) => {
    const { stage } = last(line);
    expect(unqueued(stage)).toBe(stage);
  });
});
