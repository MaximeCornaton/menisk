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
    ["what a list of values computes", "x=($(a) b); c", ["a", "c"]],
    ["what a list added to computes", "x+=(b $(a)); c", ["a", "c"]],
    ["what a list after a word computes", "local x=($(a)); c", ["a", "local x=", "c"]],
    ["what a list computes in quotes", 'x=("$(a)" b); c', ["a", "c"]],
    ["the files of a list", "x=(<(a)); c", ["a", "c"]],
    ["groups in a list, which are words of it", "x=( (a|b)* *(.) ); c", ["c"]],
    ["arithmetic, where << shifts", "(( 1 << 2 ))\nc", ["c"]],
    ["arithmetic in a word, as written", "a $((i*(2+1))) b; c", ["a $((i*(2+1))) b", "c"]],
    ["arithmetic in quotes", 'a "$((1<<2))"\nc', ["a $((1<<2))", "c"]],
    ["the arithmetic of a loop", "for ((i=0; i<<2; i++))\ndo c; done", ["for", "c", "done"]],
    ["what arithmetic computes", "a $((1+$(b 'x y')))", ["b x y", "a $((1+$(b 'x y')))"]],
    ["a group first in the output of a command", "a $((b); c)", ["b", "c", "a $((b); c)"]],
    ["a group first, piped", "a $((b) | c)", ["b", "c", "a $((b) | c)"]],
    [
      "a group alone in the output of a command",
      "a $( (b) ) $((c) )",
      ["b", "c", "a $( (b) ) $((c) )"],
    ],
    ["what arithmetic computes in single quotes", "a $((x['$(b)']))", ["b", "a $((x['$(b)']))"]],
    [
      "double quotes in arithmetic, with a quote and a parenthesis",
      `a $(("\${x//'/}"+y["))"])); b`,
      [`a $(("\${x//'/}"+y["))"]))`, "b"],
    ],
    ["a parenthesis escaped in a group in a group", "((a \\)); b)", ["a )", "b"]],
    ["a parenthesis after a word, a function or values", "f (a); (b)", ["f", "b"]],
    ["a group first in a group", "((a); b) && c", ["a", "b", "c"]],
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
    ["what a list of values computes", `x=(\${(w)"$(a '{}')"}); tsc`, ["a {}", "tsc"]],
    ["arithmetic, where << shifts", "a ${x:$((i<<1)):2}\ntsc", ["a ${x:$((i<<1)):2}", "tsc"]],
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
    [
      "in double quotes, a lone quote and then quotes of its own",
      `a "\${x:-don't}" "\${x:-"}"}"; tsc`,
      [`a \${x:-don't} \${x:-"}"}`, "tsc"],
    ],
  ])("reads a ${ } that holds %s", (_, line, commands) => {
    expect(read(line)).toEqual(commands);
  });

  // bash opens a quote at such a `'`, zsh does not.
  test.each([
    ["in a replacement", `a "\${x//'"'/y}"; tsc`, [`a \${x//'"'/y}`, "tsc"]],
    ["in a prefix", `a "\${x#'"'}"; tsc`, [`a \${x#'"'}`, "tsc"]],
    ["in a suffix", `a "\${x%%'"'*}"; tsc`, [`a \${x%%'"'*}`, "tsc"]],
    ["in a value by default", `a "\${x:-'"'}"; tsc`, [`a \${x:-'"'}`, "tsc"]],
    [
      "twice on a line",
      `a "\${x//'"'/y}"; { tsc; }; b "\${x//'"'/z}"`,
      [`a \${x//'"'/y}`, "tsc", "}", `b \${x//'"'/z}`],
    ],
    ["before a pipe", `a "\${x//'"'/y}" | tsc`, [`a \${x//'"'/y}`, "tsc"]],
  ])("reads a quote of bash %s", (_, line, commands) => {
    expect(read(line)).toEqual(commands);
  });

  test("reads a ' of zsh as a character", () => {
    expect(read(`a "\${x//'/_}"; tsc; b "\${x//'/_}"`)).toEqual([
      "a ${x//'/_}",
      "tsc",
      "b ${x//'/_}",
    ]);
  });

  const DEEP = 20_000;
  const nested = (opening: string, closing: string) =>
    `${opening.repeat(DEEP)}1${closing.repeat(DEEP)}`;

  test.each([
    ["${ } never closed", "${a:-".repeat(DEEP)],
    ["${ }", nested("${a:-", "}")],
    ["parentheses", nested("(", " )")],
    ["outputs of commands in quotes", nested('"$(a ', ')"')],
    ["arithmetic", nested("$((", "))")],
  ])("cannot read a line of too many %s", (_, line) => {
    expect(read(line)).toEqual([]);
  });

  test("counts how deep a line is, not how many it holds", () => {
    const side = ["$(a) ", "${x} ", "$((1)) "].map((one) => one.repeat(DEEP)).join("");
    expect(read(`b ${side}; tsc`).at(-1)).toBe("tsc");
  });

  test("reads a hundred ${ } one in another", () => {
    const line = `a ${"${a:-".repeat(100)}${"}".repeat(100)}; tsc`;
    expect(read(line).at(-1)).toBe("tsc");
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
    ["arithmetic closed by one parenthesis alone", `a $((\${x/(/} ) b))`],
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
