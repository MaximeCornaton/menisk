import { describe, expect, test } from "bun:test";
import { simpleCommands } from "../../src/domain/shell-line.ts";

const read = (line: string) => simpleCommands(line, "/here").map(({ words }) => words.join(" "));

describe("simpleCommands", () => {
  test.each([
    ["one", "tsc --noEmit", ["tsc --noEmit"]],
    ["each separator", "a && b || c; d | e & f\ng |& h", [..."abcdefgh"]],
    ["quotes and escapes", String.raw`a 'b;c' "d && e" f\;g 'h'"i"`, ["a b;c d && e f;g hi"]],
    ["an escaped quote", String.raw`a "b\"; c" d`, ['a b"; c d']],
    ["a quote with escapes", String.raw`a $'b\'; c' d`, [String.raw`a $'b\'; c' d`]],
    ["a $ before a quote inside quotes", `a "$'"; b`, ["a $'", "b"]],
    ["a line that goes on", "a \\\n  b", ["a b"]],
    ["its variables", "A=1 B='x y' tsc", ["tsc"]],
    ["only variables", "A=1; B=$x", []],
    ["redirections", "a b >out 2>&1 <in &>>all 2> /dev/null c", ["a b c"]],
    ["a number that is an argument", "a 2 >out", ["a 2"]],
    ["redirections before a separator", "a 2>&1|b", ["a", "b"]],
    ["a descriptor of many digits or a named one", "a 10>log {fd}>&1 b", ["a b"]],
    ["a descriptor after a separator", "a;2>x b", ["a", "b"]],
    ["a quoted number before a redirection, which is a word", 'a "2">x', ["a 2"]],
    ["parentheses", "(a; b) && c", ["a", "b", "c"]],
    ["the output of a command", 'x=$(a | b) c "$(d)"', ["a", "b", "d", "c $(d)"]],
    ["the files of a command", "a <(b)", ["b", "a"]],
    ["words that only structure", "if ! a; then b; else c; fi", ["a", "b", "c", "fi"]],
    ["a loop", "for x in a; do tsc; done", ["for x in a", "tsc", "done"]],
    ["a command the shell replaces itself with", "exec tsc a; A=1 exec jest", ["tsc a", "jest"]],
    [
      "words of the shell before a command",
      "command tsc; time tsc; time exec tsc",
      ["tsc", "tsc", "tsc"],
    ],
    ["only a word of the shell", "exec >log; time", []],
    [
      "words of the shell with options of their own",
      "exec -c -l tsc; exec -cl -a name jest; command -p -- tsc; time -p -- jest; time -p A=1 tsc",
      ["tsc", "jest", "tsc", "jest", "tsc"],
    ],
    [
      "letters of their options written together",
      "exec -aname tsc; exec -la name jest; command -pp tsc; time -pp jest",
      ["tsc", "jest", "tsc", "jest"],
    ],
    [
      "a query of command, as written",
      "command -v tsc; command -V tsc",
      ["command -v tsc", "command -V tsc"],
    ],
    [
      "another option leaves the line as written",
      "exec -z tsc; time -l tsc; command -x jest",
      ["exec -z tsc", "time -l tsc", "command -x jest"],
    ],
    ["time by its path, a program", "/usr/bin/time -p tsc", ["/usr/bin/time -p tsc"]],
    ["time before a group, a keyword", "time { tsc; }", ["tsc", "}"]],
    ["time before a negation, a keyword", "time ! tsc", ["tsc"]],
    ["a comment", "a # b; c\nd", ["a", "d"]],
    ["a # inside a word", "a b#c", ["a b#c"]],
    ["a heredoc", "a <<'E' | b\ntsc\nE\nc", ["a", "b", "c"]],
    ["an indented heredoc", "a <<-E\n\ttsc\n\tE\nc", ["a", "c"]],
    ["a heredoc that holds its end among other words", "a <<E\n E\nE \n\tE\ntsc\nE\nc", ["a", "c"]],
    ["an indented heredoc with a space before its end", "a <<-E\n E\ntsc\n\tE\nc", ["a", "c"]],
    ["two heredocs", "a <<E <<F\nx\nE\ny\nF\nc", ["a", "c"]],
    ["a heredoc without its end", "a <<E\ntsc", ["a"]],
    ["a text in place of a file", "a <<< tsc\nb", ["a", "b"]],
    ["a list of values", "x=(tsc b); c", ["c"]],
    ["a function", "f() { tsc; }", ["f { tsc", "}"]],
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell
    ["what the shell computes, as written", "a $x ${y:-'b c'} `d`", ["a $x ${y:-'b c'} `d`"]],
  ])("%s", (_, line, commands) => {
    expect(read(line)).toEqual(commands);
  });

  // To a shell, only a space, a tab and a new line stand between two words.
  test.each([
    ["a no-break space", "\u00a0"],
    ["a carriage return", "\r"],
    ["a vertical tab", "\v"],
    ["a form feed", "\f"],
    ["a line separator", "\u2028"],
    ["a byte order mark", "\ufeff"],
  ])("reads %s as a character of its word", (_, character) => {
    expect(read(`ls |${character}cat`)).toEqual(["ls", `${character}cat`]);
    expect(read(`a${character}2>out b`)).toEqual([`a${character}2 b`]);
    expect(read(`ls${character}\npwd`)).toEqual([`ls${character}`, "pwd"]);
  });

  test.each([
    ["a quote without its end", "tsc 'a"],
    ["a double quote without its end", 'tsc "a'],
    ["a parenthesis without its end", "(tsc"],
    ["a parenthesis without its start", "case x in a) tsc;; esac"],
    ["nothing", " \n"],
  ])("reports nothing of %s", (_, line) => {
    expect(read(line)).toEqual([]);
  });
});

describe("the folder of a command", () => {
  const folder = (line: string) => simpleCommands(line, "/here").at(-1)?.folder;

  test.each([
    ["tsc", "/here"],
    ["cd a && cd 'b c'; tsc", "/here/a/b c"],
    ["cd a && cd /b && tsc", "/b"],
    ["(cd a && x); tsc", "/here"],
    ["cd a && (tsc)", "/here/a"],
    ["time cd a && tsc", "/here/a"],
  ])("%s", (line, expected) => {
    expect(folder(line)).toBe(expected);
  });

  test.each([
    "command cd a",
    "time command cd a",
    "command time cd a",
    'cd "$x"',
    "cd ~/a",
    "cd '$x'",
    "cd -",
    "cd",
    "cd a b",
    "cd $x && cd a",
  ])("cannot be told after %s", (line) => {
    const found = simpleCommands(`${line}; tsc`, "/here");
    expect(found.map(({ words, folder }) => ({ words, folder }))).toEqual([
      { words: ["tsc"], folder: undefined },
    ]);
  });
});

describe("what a rule of a person is asked about", () => {
  const read = (line: string) =>
    simpleCommands(line, "/here").map(({ stage, pipeline }) => ({
      stage: `${stage.head}${stage.words.map(({ typed }) => typed).join("")}`,
      pipeline: pipeline.map(({ words }) => words.map(({ text }) => text).join(" ")),
    }));

  test("is the command as typed: variables, words of the shell and redirections kept", () => {
    expect(read("A='1 2' time npm test > 'a b' 2>&1")).toEqual([
      { stage: "A='1 2' time npm test > 'a b' 2>&1", pipeline: ["A=1 2 time npm test"] },
    ]);
  });

  test.each([
    ["a | b |& c", ["a", "b", "c"]],
    ["a |\nb", ["a", "b"]],
    ["a | \\\nb", ["a", "b"]],
  ])("stands in its pipeline in %p", (line, pipeline) => {
    expect(read(line).map((command) => command.pipeline)).toEqual(pipeline.map(() => pipeline));
  });

  test.each(["a || b", "a && b", "a; b", "a & b", "a\nb", "(a) | (b)"])(
    "does not join the two sides of %p",
    (line) => {
      expect(read(line).map(({ pipeline }) => pipeline)).toEqual([["a"], ["b"]]);
    },
  );
});
