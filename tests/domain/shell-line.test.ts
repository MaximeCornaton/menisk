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
    ["parentheses", "(a; b) && c", ["a", "b", "c"]],
    ["parentheses after a word of the shell", "time (a); ! (b)", ["a", "b"]],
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

  // biome-ignore-start lint/suspicious/noTemplateCurlyInString: shell
  test.each([
    ["a } in single quotes", "a ${x:-'}'}; tsc", ["a ${x:-'}'}", "tsc"]],
    ["a } in double quotes", 'a ${x:-"}"}; tsc', ['a ${x:-"}"}', "tsc"]],
    ["a } in a quote with escapes", "a ${x:-$'}'}; tsc", ["a ${x:-$'}'}", "tsc"]],
    ["a } escaped", "a ${x//\\}/y}; tsc", ["a ${x//\\}/y}", "tsc"]],
    ["one inside another", "a ${x:-${y:-'}'}}; tsc", ["a ${x:-${y:-'}'}}", "tsc"]],
    ["a brace alone, which is no pair", "a ${x:-{}; tsc", ["a ${x:-{}", "tsc"]],
    ["a list of values, in zsh's words", `x=(\${(w)"$(a '{}')"}); tsc`, ["tsc"]],
    [
      "the output of a command, and the quotes of its own",
      `x \${(w)"$(a | awk '{print $0}')"}; tsc`,
      ["a", "awk {print $0}", `x \${(w)"$(a | awk '{print $0}')"}`, "tsc"],
    ],
    ["the output of a command that holds a }", "a ${x:-$(b '}')}", ["b }", "a ${x:-$(b '}')}"]],
    ["a group in the output of a command", "a ${x:-$( { b; })}", ["b", "}", "a ${x:-$( { b; })}"]],
    ["in double quotes, a lone quote", `a "\${x:-don't}"; tsc`, ["a ${x:-don't}", "tsc"]],
    ["in double quotes, quotes of its own", 'a "${x:-"}"}"; tsc', ['a ${x:-"}"}', "tsc"]],
    [
      "in double quotes, one inside another",
      `a "\${x:-\${y:-'}}"; tsc`,
      ["a ${x:-${y:-'}}", "tsc"],
    ],
  ])("reads a ${ } that holds %s", (_, line, commands) => {
    expect(read(line)).toEqual(commands);
  });
  // biome-ignore-end lint/suspicious/noTemplateCurlyInString: shell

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
    ["a ${ without its end", `tsc \${x:-'}'`],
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
    ["cd . && tsc", "/here"],
    ["cd a/ && cd ../a/./b//.. && tsc", "/here/a"],
    ["cd /a/../b/ && tsc", "/b"],
    ["cd ../../.. && tsc", "/"],
    ["cd / && cd a && tsc", "/a"],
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
    expect(simpleCommands(`${line}; tsc`, "/here")).toMatchObject([
      { words: ["tsc"], folder: undefined },
    ]);
  });
});

describe("where a command stands in its line", () => {
  const read = (line: string) =>
    simpleCommands(line, "/here").map(({ from, to, starts }) => ({
      written: line.slice(from, to).trim(),
      words: starts.map((start) => line.slice(start).split(" ")[0]),
    }));

  test("is told with its variables, the words of the shell and its redirections", () => {
    expect(read("A=1 time npm test >o 2>&1; >log ls")).toEqual([
      { written: "A=1 time npm test >o 2>&1", words: ["npm", "test"] },
      { written: ">log ls", words: ["ls"] },
    ]);
  });
});
