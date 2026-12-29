import { describe, expect, test } from "bun:test";
import {
  areNamedFiles,
  isDirect,
  NormalLine,
  targetsAfter,
} from "../../src/domain/command-line.ts";
import { isComputed } from "../../src/domain/words.ts";
import { XARGS_TARGETS } from "../../src/domain/wrappers.ts";

const lineOf = (command: string | readonly string[]) =>
  NormalLine.of(typeof command === "string" ? command.split(" ") : command);

test.each([
  "menisk status",
  "menisk explain -- tsc --noEmit",
  "menisk history --days 7",
  "~/.local/bin/menisk status",
  "/anywhere/menisk tokens",
])("the hook never sees `%s` as a command to queue, whatever the size of the machine", (line) => {
  expect(isDirect(lineOf(line))).toBe(false);
});

describe("isDirect", () => {
  test.each([
    "tsc --noEmit",
    "node_modules/.bin/eslint src/**/*.ts",
    "/anywhere/node_modules/.bin/tsc -p tsconfig.json",
    "npx tsc -p apps/one/tsconfig.json",
    "pnpm --filter app type-check",
    "bun run check",
    "corepack pnpm@10.12.4 lint",
    "node_modules/.bin/vitest run src",
    "env NODE_OPTIONS=--max-old-space-size=8192 npx tsc",
    "nice -n 5 timeout 600 npx tsc",
    "xargs bun test",
    "find . -exec tsc {} +",
  ])("its words and its repository say it all: %s", (line) => {
    expect(isDirect(lineOf(line))).toBe(true);
  });

  test.each([
    ["a shell", ["bash", "-c", "cd other && tsc"]],
    ["a shell with its path", ["/bin/zsh", "-lc", "tsc"]],
    ["a shell behind env", ["env", "A=1", "sh", "-c", "tsc"]],
    ["a shell behind a runner", ["pnpm", "exec", "bash", "check"]],
    ["a whole command in one word", ["npx", "-c", "cd other && tsc"]],
    ["env that moves", ["env", "-C", "other", "tsc"]],
    ["another program", ["docker", "build", "."]],
    ["nothing to run", ["env", "A=1"]],
    ["no command", []],
    ["-C", ["pnpm", "-C", "other", "lint"]],
    ["-C glued to its folder", ["pnpm", "-Cother", "lint"]],
    ["--cwd", ["yarn", "--cwd", "other", "lint"]],
    ["--dir", ["pnpm", "--dir=other", "lint"]],
    ["--prefix", ["npm", "run", "lint", "--prefix", "other"]],
    ["an absolute path", ["npx", "tsc", "-p", "/other/tsconfig.json"]],
    ["an absolute path in an option", ["npx", "tsc", "--project=/other"]],
    ["an absolute path glued to a letter", ["npx", "tsc", "-p/other"]],
    ["a path that goes up glued to a letter", ["npx", "tsc", "-p../other"]],
    ["a path that goes up", ["npx", "eslint", "src/../../other"]],
    ["a tool found elsewhere", ["env", "PATH=/other/bin", "tsc"]],
    ["a tool found elsewhere, in a text env splits", ["env", "-S", "PATH=/other/bin tsc"]],
    ["a wrapper whose command is a shell", ["nice", "sh", "-c", "tsc"]],
  ])("%s", (_, command) => {
    expect(isDirect(lineOf(command))).toBe(false);
  });
});

/** A line, then what its normal form is: the command, its variables, and where its arguments are in the line. */
type Reading = [
  line: string | readonly string[],
  words: string,
  assignments: readonly string[],
  span: { from: number; to: number } | undefined,
];

describe("the normal form of a line", () => {
  test.each<Reading>([
    ["tsc --noEmit", "tsc --noEmit", [], { from: 1, to: 2 }],
    ["nice tsc", "tsc", [], { from: 2, to: 2 }],
    ["nice -n 10 tsc -p 2", "tsc -p 2", [], { from: 4, to: 6 }],
    ["nice -15 /usr/bin/timeout -k 5s -s KILL 10m npx tsc", "npx tsc", [], { from: 9, to: 10 }],
    ["gtimeout --foreground 0.5h pnpm lint", "pnpm lint", [], { from: 4, to: 5 }],
    ["timeout -f -p -v 5 tsc", "tsc", [], { from: 6, to: 6 }],
    ["timeout -fpv 5 tsc", "tsc", [], { from: 4, to: 4 }],
    ["timeout 900 $H npx tsc", "$H npx tsc", [], { from: 3, to: 5 }],
    ["nohup tsc -p a", "tsc -p a", [], { from: 2, to: 4 }],
    ["command tsc", "tsc", [], { from: 2, to: 2 }],
    ["caffeinate -i -t 10 tsc", "tsc", [], { from: 5, to: 5 }],
    ["stdbuf -oL -e 0 tsc", "tsc", [], { from: 5, to: 5 }],
    ["time -p tsc", "tsc", [], { from: 3, to: 3 }],
    // Letters written together are each an option, the last one maybe with a value.
    ["nice --10 tsc", "tsc", [], { from: 3, to: 3 }],
    ["timeout -vk 5 60 tsc", "tsc", [], { from: 5, to: 5 }],
    ["timeout -vk5 60 tsc", "tsc", [], { from: 4, to: 4 }],
    ["caffeinate -dims tsc", "tsc", [], { from: 3, to: 3 }],
    ["time -lp tsc", "tsc", [], { from: 3, to: 3 }],
    ["xargs -0rn1 bun test", `bun test ${XARGS_TARGETS}`, [], { from: 3, to: 4 }],
    ["/usr/bin/time -l -o out.txt -f %e npx tsc", "npx tsc", [], { from: 7, to: 8 }],
    ["env tsc", "tsc", [], { from: 2, to: 2 }],
    ["env - tsc", "tsc", [], { from: 3, to: 3 }],
    ["env my-conn=1 é=2 tsc", "tsc", ["my-conn=1", "é=2"], { from: 4, to: 4 }],
    ["env =a tsc", "=a tsc", [], { from: 2, to: 3 }],
    ["env -i -u HOME A=1 B= npx tsc", "npx tsc", ["A=1", "B="], { from: 7, to: 8 }],
    [
      "env NODE_OPTIONS=--max-old-space-size=8192 npx tsc",
      "npx tsc",
      ["NODE_OPTIONS=--max-old-space-size=8192"],
      { from: 3, to: 4 },
    ],
    [["env", "-S", "A=1 npx jest"], "npx jest", ["A=1"], undefined],
    [["env", "-S", "npx", "jest"], "npx jest", [], undefined],
    [["env", "-S", "A=1 nice npx jest"], "npx jest", ["A=1"], undefined],
    ["nice env A=1 xargs npx jest", `npx jest ${XARGS_TARGETS}`, ["A=1"], { from: 5, to: 6 }],
    ["xargs bun test", `bun test ${XARGS_TARGETS}`, [], { from: 2, to: 3 }],
    // An option that goes by two names has one value: the last one given.
    ["xargs -P 4 --max-procs=1 bun test", `bun test ${XARGS_TARGETS}`, [], { from: 5, to: 6 }],
    [
      "parallel -j 4 --jobs 1 vitest run ::: a",
      `vitest run ${XARGS_TARGETS}`,
      [],
      { from: 6, to: 7 },
    ],
    ["xargs -n 1 -P 1 bun test", `bun test ${XARGS_TARGETS}`, [], { from: 6, to: 7 }],
    ["xargs -n1 -P1 -0 bun test", `bun test ${XARGS_TARGETS}`, [], { from: 5, to: 6 }],
    ["xargs -I {} bun test {}", `bun test {} ${XARGS_TARGETS}`, [], { from: 4, to: 6 }],
    [
      "xargs --max-args 1 --max-procs=1 bun test",
      `bun test ${XARGS_TARGETS}`,
      [],
      { from: 5, to: 6 },
    ],
    ["xargs -- bun test", `bun test ${XARGS_TARGETS}`, [], { from: 3, to: 4 }],
    ["find . -exec tsc {} +", `tsc ${XARGS_TARGETS}`, [], { from: 4, to: 4 }],
    ["find . -exec npx jest {} +", `npx jest ${XARGS_TARGETS}`, [], { from: 4, to: 5 }],
    ["find . -name a -ok eslint -c b {} ;", `eslint -c b ${XARGS_TARGETS}`, [], { from: 6, to: 8 }],
    ["find . -exec eslint a ;", `eslint a ${XARGS_TARGETS}`, [], { from: 4, to: 5 }],
    ["parallel -j 1 vitest run ::: a b", `vitest run ${XARGS_TARGETS}`, [], { from: 4, to: 5 }],
    [
      "parallel --jobs=1 -k vitest run :::: files",
      `vitest run ${XARGS_TARGETS}`,
      [],
      { from: 4, to: 5 },
    ],
    ["parallel -j1 vitest run", `vitest run ${XARGS_TARGETS}`, [], { from: 3, to: 4 }],
  ])("%p reads as %p, with %p", (line, words, assignments, span) => {
    const read = lineOf(line);
    expect([read.words.join(" "), read.assignments, read.span]).toEqual([words, assignments, span]);
    expect(read.raw).toEqual(typeof line === "string" ? line.split(" ") : line);
  });

  // Past `DEEPEST_WRAPPERS` of them the line is one that cannot be placed, so that reading it costs its length.
  test.each([
    [16, "tsc"],
    [17, "nice tsc"],
  ])("%i wrappers leave %s", (count, command) => {
    expect(lineOf(`${"nice ".repeat(count)}tsc`).words.join(" ")).toBe(command);
  });

  test.each([
    ["env A=1 b-c=2 tsc", [1, 2]],
    ["env -i - a/b=1 tsc", [3]],
    ["nice env A=1 timeout 5 env B=2 tsc", [2, 6]],
    ["env tsc a=1", []],
    ["find . -exec env A=1 tsc {} +", [4]],
  ])("%s: the arguments that give a variable are %j", (line, places) => {
    expect([...lineOf(line).assigned]).toEqual(places);
  });

  test("a variable inside a word of env -S is no argument of the line", () => {
    const line = lineOf(["env", "-S", "A=1 tsc"]);
    expect([line.assignments, [...line.assigned]]).toEqual([["A=1"], []]);
  });

  // A wrapper that cannot place its command leaves the line as it was written, so it is judged as written.
  test.each([
    "nice",
    "nice -z tsc",
    "timeout -vz 5 tsc",
    "timeout -vk",
    "xargs -0i bun test",
    "timeout tsc",
    "timeout 5",
    "nohup",
    "nohup -x tsc",
    "exec tsc",
    "command -v tsc",
    "command -V tsc",
    "caffeinate -z tsc",
    "time",
    "time -x tsc",
    "env",
    "env A=1",
    "env -C d tsc",
    "env -P /x tsc",
    "env -x tsc",
    "env -S",
    "xargs",
    "xargs -n",
    "xargs -i bun test",
    "xargs -e bun test",
    "xargs -l bun test",
    "xargs --replace bun test",
    "xargs -P 4 npx vitest run",
    "xargs -P4 npx vitest run",
    "xargs -P 0 npx vitest run",
    "xargs --max-procs=2 npx vitest run",
    "xargs --max-procs 8 npx vitest run",
    "find . -execdir tsc {} +",
    "find . -okdir tsc {} +",
    "find . -exec tsc {} + -exec eslint {} +",
    "find . -exec tsc {} + -ok eslint {} ;",
    "find . -exec tsc +",
    "find . -exec tsc {}",
    "find . -exec {} ;",
    "find . -name a",
    "parallel -j4 vitest run ::: a",
    "parallel --jobs 2 vitest run ::: a",
    "parallel vitest run ::: a",
    "parallel -j 1 --jobs 4 vitest run ::: a",
    "xargs -P 1 --max-procs=4 bun test",
    "parallel -j 1 --wd d vitest ::: a",
    "parallel -j 1 --workdir d vitest ::: a",
    "parallel -j 1 ::: a",
  ])("%s is not read: it stays as written", (line) => {
    const read = lineOf(line);
    expect([read.words, read.assignments]).toEqual([line.split(" "), []]);
  });

  test.each([
    [["env", "-S", 'A="b c" tsc']],
    [["env", "-S", String.raw`tsc a\_b`]],
    [["parallel", "-j", "1", "npx vitest run {}", ":::", "a"]],
    [["parallel", "-j", "1", "cd x && npx vitest run", ":::", "a"]],
  ])("%p is not read, as a shell would read it", (line) => {
    expect(lineOf(line).words).toEqual(line);
  });

  test("names no more than one program as the command", () => {
    expect(lineOf("xargs nice xargs bun test").words).toEqual([
      "bun",
      "test",
      XARGS_TARGETS,
      XARGS_TARGETS,
    ]);
  });
});

describe("what the shell computes", () => {
  test.each(["$f", "$(x)", "`x`", "~/a", "a$b", XARGS_TARGETS])("%s is computed", (word) => {
    expect(isComputed(word)).toBe(true);
  });

  test.each(["a.ts", "-p", "a~b", "src/*.ts", "{a,b}"])("%s is not", (word) => {
    expect(isComputed(word)).toBe(false);
  });
});

describe("namesOnlyFiles", () => {
  const isFolder = (path: string) => ["src", ".", "./"].includes(path);
  const named = (line: string) => {
    const words = line.split(" ");
    return areNamedFiles(targetsAfter(words, words[0]?.length ?? 0), /\.tsx?$/, isFolder);
  };

  test.each([
    "eslint src/a.ts",
    "eslint --max-warnings 0 src/a.ts src/b.tsx",
    "eslint -c eslint.config.js src/a.ts",
  ])("only files: %s", (line) => {
    expect(named(line)).toBe(true);
  });

  test.each([
    ["no target", "eslint --fix"],
    ["a config file is not a target", "eslint -c eslint.config.ts"],
    ["another kind of file", "eslint src/a.js"],
    ["a folder", "eslint src"],
    ["what the shell has yet to compute", "eslint $changed"],
    ["a folder beside a file", "eslint src/a.ts src"],
    ["the current folder", "eslint . src/a.ts"],
    ["extensions to look for", "eslint --ext .ts src/a.ts"],
    ["a shell, which may do more", "bash -c eslint src/a.ts"],
  ])("%s: %s", (_, line) => {
    expect(named(line)).toBe(false);
  });
});
