import { describe, expect, test } from "bun:test";
import { refusalsOf, speakingOf } from "../../src/domain/person-rules.ts";
import { askedOf } from "../../src/domain/queued-form.ts";
import { simpleCommands } from "../../src/domain/shell-line.ts";

/** Where the queued form is written in a line of a row, before the command the row is about. */
const HERE = "{}";
const QUEUE = "menisk run --cost 2 -- ";

const commandsOf = (line: string) => askedOf(line, simpleCommands(line, "/here"));

/** The command that stands at a place of a line, the innermost one when one holds another. */
function commandAt(line: string, at: number) {
  const [found] = commandsOf(line)
    .filter(({ command: { from, to } }) => from <= at && at < to)
    .sort(
      (one, other) => one.command.to - one.command.from - (other.command.to - other.command.from),
    );
  if (!found) throw new Error(`no command at ${at} of ${line}`);
  return found;
}

/** Whether a rule keeps the command of a row quiet, plain or queued as the hook asks it. */
function speaks(pattern: string, row: string, queue = ""): boolean {
  const { asked, queued } = commandAt(row.replace(HERE, queue), row.indexOf(HERE));
  const question = queue ? queued?.asked : asked;
  if (!question) throw new Error(`nothing queued in ${row}`);
  return speakingOf(refusalsOf(pattern, "f"))(question) !== undefined;
}

describe("a pattern of stars and spaces", () => {
  test.each(["*", "", "  ", "* *", "''"])("is not kept: %p", (pattern) => {
    expect(refusalsOf(pattern, "f")).toEqual([]);
  });

  test("is told apart from a rule, kept as the person wrote it with its file", () => {
    expect(refusalsOf("npm  'x':*", "f")).toEqual([{ pattern: "npm  'x':*", source: "f" }]);
  });
});

describe("a rule keeps quiet, plain and queued,", () => {
  test.each([
    ["npm root", "{}npm root"],
    ["npm root *", "{}npm root"],
    ["npm root:*", "{}timeout 5 npm root"],
    ["NODE_ENV=test npm root --u12*", "NODE_ENV=test {}npm root --u12"],
    ["NODE_ENV=test npm root --u12*", "{}NODE_ENV=test npm root --u12"],
    ["time npm root --u10*", "time {}npm root --u10"],
    ["npm root --u13 'a b'*", "{}npm root --u13 'a b'"],
    ["npm root --u15 > /dev/null", "{}npm root --u15 > /dev/null"],
    ["echo  t09  x*", "{}echo t09 x"],
    ["echo t12 \\* x", "{}echo t12 \\* x"],
    ["npm * | tail*", "{}npm --version | tail -1"],
    ["echo t06", "{}echo t06 2>&1"],
    ["npm root", "{}/usr/local/bin/npm root"],
    // Redirections, pipes and their descriptors.
    ["npm root>o", "{}npm root>o"],
    ["npm root>o", "{}npm root>o|tail -1"],
    ["npm root", "{}npm root &>o"],
    ["npm root </dev/null", "{}npm root</dev/null"],
    ["npm root | tail*", "{}npm root 2>&1 | tail -1"],
    ["npm root | tail*", "{}npm root 2>/dev/null | tail -1"],
    ["npm root | tail*", "{}npm root|tail -1"],
    ["npm root | tail*", "{}npm root|&tail -1"],
    ["npm root |& tail*", "{}npm root 2>/dev/null |& tail -1"],
    ["npm root | tail*", "{}npm root 10>log | tail -1"],
    ["npm root | tail*", "{}npm root 10>&1 | tail -1"],
    ["npm root | tail*", "{}npm root {fd}>log | tail -1"],
    ["npm root | tail*", "cd sub && {}npm root | tail -1"],
    ["npm root | tail*", "FOO=1 {}npm root |\ntail -1"],
    ["npm root | timeout *", "{}npm root 2>&1 | timeout 5 tail -1"],
    ["npm root | xargs *", "{}npm root|xargs echo"],
    ["2>/dev/null npm root*", "{}2>/dev/null npm root"],
    ["(npm root*", "({}npm root) | tail -1"],
    ["echo $(npm root)*", "echo $({}npm root)"],
    ["cat <(npm root)*", "cat <({}npm root)"],
    ["npm root <<<x | tail*", "{}npm root <<<x | tail -1"],
    // Whatever stands before a program, with no list of what may.
    ["npm root", "{}sudo -n npm root"],
    ["npm root", "sudo -n {}npm root"],
    ["npm root", "{}setsid npm root"],
    ["npm root", "setsid {}npm root"],
    ["npm root", "{}watch npm root"],
    ["npm root", "{}ionice -c3 npm root"],
    ["npm root", "{}flock /tmp/lock npm root"],
    ["npm root", "{}nocorrect npm root"],
    ["npm root", "{}noglob npm root"],
    ["npm root", "{}A[0]=1 npm root"],
    ["npm root", "npm exec {}npm root"],
    ["npm exec x", "npm exec {}x"],
    ["npm root", "{}menisk run -- npm root"],
    ["npm root", "time ({}npm root)"],
    // Its own arguments may name the queue.
    ["npm test -- menisk*", "{}npm test -- menisk run -- foo"],
    ["timeout *", "{}timeout 5 npm test"],
    // A word next to a star is a part of a word.
    ["npm run bui*", "{}npm run build"],
    ["npm run *ild", "{}npm run build"],
    ["npm run *uil*", "{}npm run build"],
    ["npm run:*", "{}npm run build"],
    ["npm * --force", "{}npm test --force"],
    // Quotes are taken away, and read as spaces.
    ["npm test", "{}n'p'm \"te\"st"],
    ["npm test", "{}npm te\\\nst"],
    ["npx jest", "{}env -S 'npx jest'"],
    // A rule that starts with no word, or has none.
    ["./*", "{}./gradlew test"],
    ["* && *", "{}npm test && ls"],
    // An agent reads the script a shell is given, glued to its option or not.
    ["rm -rf *", "{}bash -c'rm -rf x'"],
    // A rule that starts a command of its own with a sign may speak of any command of a line that holds its words.
    ["./* | tail*", "{}./node_modules/.bin/jest | tail -1"],
    ["echo *| ./*", "echo x | {}./gradlew test"],
    ["cd sub && ./*", "cd sub && {}./gradlew test"],
    ["(./*", "({}./gradlew test)"],
    ["> /dev/*", "{}npm test 2>/dev/null"],
    // Wider than the agent on purpose: the words of the rule are all in the line.
    ["npm run build", "{}npm run build:docs"],
    ["npm run deploy*", "{}npm run build && ./deploy.sh"],
  ])("%p on %p", (pattern, row) => {
    expect([speaks(pattern, row), speaks(pattern, row, QUEUE)]).toEqual([true, true]);
  });
});

describe("a rule leaves told, and lets through queued,", () => {
  test.each([
    ["git push *", "{}npm test && git push"],
    ["npm publish*", "{}npm test"],
    ["rm -rf *", "rm -rf dist && {}npm run build"],
    ["npm test", "{}npm run tests"],
    ["vi", "{}vitest run"],
    ["npm run *", "{}npm test"],
    ["./*", "{}npm test"],
    // The fork bomb of published lists has no word: its signs are not in an ordinary line.
    [":(){ :|:& };:", "{}npm test"],
    ["menisk run -- npm *", "{}npm test"],
    // The two signs of `&&` are one: it starts a command with a word.
    ["cd sub && npm test", "cd sub && npm test; {}ls"],
    // A rule reads its words as a line does: letters of any alphabet are one word, never cut at them.
    ["ploie", "{}déploie x"],
    ["npm run сборка", "{}npm run test"],
    // The queued command is asked about, not the whole line.
    ["npm x", "npm x && {}git push"],
  ])("%p on %p", (pattern, row) => {
    expect([speaks(pattern, row), speaks(pattern, row, QUEUE)]).toEqual([false, false]);
  });
});

test("a rule whose star stands for what parts two commands is the shape left", () => {
  expect(speaks("cd sub*./*", "cd sub && {}./gradlew", QUEUE)).toBe(false);
});

test("the commands of a line are each answered for themselves", () => {
  const speaking = speakingOf(refusalsOf("npm root | tail*", "f"));
  const answers = commandsOf("npm x; npm root | tail -1; ls").map(({ asked }) => !!speaking(asked));
  expect(answers).toEqual([true, true, true, false]);
});

describe("the queued form", () => {
  const queuedOf = (line: string) => commandsOf(line).at(-1)?.queued;

  test.each([
    ["menisk run -- npm test", "npm test", "npm test"],
    ["menisk run --cost 2 -- npm test", "npm test", "npm test"],
    ["nice menisk run -- npm test", "npm test", "nice npm test"],
    ['"$HOME/.local/bin/menisk" run -- npm test', "npm test", "npm test"],
    ["menisk run -- menisk run -- npm test", "npm test", "npm test"],
    ["menisk run -- A=1 npm test", "npm test", "A=1 npm test"],
    ["a && menisk run -- b; menisk run -- c", "c", "c"],
  ])("%p runs %p", (line, runs, written) => {
    expect(queuedOf(line)?.runs.join(" ")).toBe(runs);
    expect(queuedOf(line)?.asked.command.trim().split(/\s+/).join(" ")).toBe(written);
  });

  test("takes the blanks behind its `--` with it", () => {
    expect(queuedOf("(menisk run --  ./a)")?.asked.line).toBe("(./a)");
  });

  test("is taken out of the whole line, each one", () => {
    const line = "menisk run -- a && menisk run -- b";
    expect(queuedOf(line)?.asked.line.split(/\s+/).join(" ").trim()).toBe("a && b");
  });

  test("is taken out at its own place, not where the same text is first read", () => {
    const line = "echo 'menisk run --' && menisk run -- a";
    expect(queuedOf(line)?.asked.line.split(/\s+/).join(" ")).toBe("echo 'menisk run --' && a");
  });

  test.each(["npm test", "menisk status", "menisk run npm test", "other run -- npm test"])(
    "is not in %p",
    (line) => {
      expect(queuedOf(line)).toBeUndefined();
    },
  );
});

/** What an agent may take from a command before it compares it with a rule. */
const TAKEN = {
  before: ["", "NODE_ENV=test ", "FOO='a b' ", "time ", "timeout 5 ", "nice -n 5 ", ">log "],
  after: ["", " 2>&1", " > /dev/null", ">o", "&>o", " </dev/null"],
};
const PROGRAMS = ["npm", "/usr/local/bin/npm"];
const ARGUMENTS = ["root", "root --w2", "test --force", "run 'build:docs'", "run \\* x"];
/** What may stand around the command. */
const AROUND: readonly (readonly [before: string, after: string])[] = [
  ["", ""],
  ["cd sub && ", ""],
  ["", " | tail -1"],
  ["", "|& tail -1"],
  ["", "; git push"],
  ["cat x | ", ""],
];

/** A generator that gives the same draws at each run, so that a failure can be run again. */
function drawsFrom(seed: number) {
  let state = seed;
  const below = (limit: number) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % limit;
  };
  const oneOf = <Value>(values: readonly Value[]): Value => {
    const value = values[below(values.length)];
    if (value === undefined) throw new Error("nothing to draw from");
    return value;
  };
  return { below, oneOf };
}

/** The glob of an agent: `*` stands for any text, and ` *` at the end for nothing as well. */
function globOf(pattern: string): RegExp {
  const parts = pattern.split("*").map((part) => part.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${parts.join(".*").replace(/ \.\*$/, "( .*)?")}$`, "s");
}

/** A rule cut out of a text an agent compares, with stars where it was cut and in places of its own. */
function ruleFrom(text: string, { below }: ReturnType<typeof drawsFrom>): string {
  const [from, to] = below(2)
    ? [0, text.length - below(text.length)]
    : [below(text.length), text.length];
  const hole = from + below(to - from);
  const middle = below(2)
    ? `${text.slice(from, hole)}*${text.slice(hole + below(to - hole), to)}`
    : text.slice(from, to);
  return `${from > 0 ? "*" : ""}${middle}${to < text.length ? "*" : ""}`;
}

test("a rule that a model of an agent matches plain and not queued keeps the command quiet", () => {
  const draws = drawsFrom(20_261_229);
  const { oneOf } = draws;
  let gone = 0;
  let told = 0;
  for (let turn = 0; turn < 20_000; turn++) {
    const [before, after] = [oneOf(TAKEN.before), oneOf(TAKEN.after)];
    const [head, tail] = oneOf(AROUND);
    // After another command, a program starts with a word: a rule whose star runs from that command into a
    // sign is the shape left, told in docs/internals.md.
    const program = head ? "npm" : oneOf(PROGRAMS);
    const command = `${program} ${oneOf(ARGUMENTS)}`;
    const row = `${head}${before}{}${command}${after}${tail}`;
    // The line, and the command alone, each with what is around the program taken away or not.
    const compared = (queue: string) =>
      ["", before].flatMap((kept) =>
        ["", after].flatMap((end) => {
          const alone = `${kept}${queue}${command}${end}`;
          return [alone, `${head}${alone}${tail}`];
        }),
      );
    const pattern = ruleFrom(oneOf(compared("")), draws);
    if (refusalsOf(pattern, "f").length === 0) continue;
    const glob = globOf(pattern);
    const goesAround =
      compared("").some((text) => glob.test(text)) &&
      !compared(QUEUE).some((text) => glob.test(text));
    const quiet = speaks(pattern, row);
    expect({ pattern, row, queued: speaks(pattern, row, QUEUE) }).toEqual({
      pattern,
      row,
      queued: quiet,
    });
    if (goesAround) expect({ pattern, row, quiet }).toEqual({ pattern, row, quiet: true });
    gone += Number(goesAround);
    told += Number(!quiet);
  }
  // Both sides were drawn.
  expect(Math.min(gone, told)).toBeGreaterThan(100);
});
