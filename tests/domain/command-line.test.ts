import { describe, expect, test } from "bun:test";
import { isDirect, namesOnlyFiles, withoutWrappers } from "../../src/domain/command-line.ts";

test.each([
  "menisk status",
  "menisk explain -- tsc --noEmit",
  "menisk history --days 7",
  "~/.local/bin/menisk status",
  "/anywhere/menisk tokens",
])("the hook never sees `%s` as a command to queue, whatever the size of the machine", (line) => {
  expect(isDirect(line.split(" "))).toBe(false);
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
  ])("its words and its repository say it all: %s", (line) => {
    expect(isDirect(line.split(" "))).toBe(true);
  });

  test.each([
    ["a shell", ["bash", "-c", "cd other && tsc"]],
    ["a shell with its path", ["/bin/zsh", "-lc", "tsc"]],
    ["a shell behind env", ["env", "A=1", "sh", "-c", "tsc"]],
    ["a shell behind a runner", ["pnpm", "exec", "bash", "check"]],
    ["a whole command in one word", ["npx", "-c", "cd other && tsc"]],
    ["env that moves", ["env", "-C", "other", "tsc"]],
    ["env that splits a text", ["env", "-S", "tsc -p other"]],
    ["another program", ["make", "lint"]],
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
    ["a path that goes up", ["npx", "eslint", "src/../../other"]],
    ["a tool found elsewhere", ["env", "PATH=/other/bin", "tsc"]],
  ])("%s", (_, command) => {
    expect(isDirect(command)).toBe(false);
  });
});

describe("withoutWrappers", () => {
  test.each([
    ["tsc --noEmit", "tsc --noEmit"],
    ["nice tsc", "tsc"],
    ["nice -n 10 tsc -p 2", "tsc -p 2"],
    ["nice -15 /usr/bin/timeout -k 5s -s KILL 10m npx tsc", "npx tsc"],
    ["gtimeout --foreground 0.5h pnpm lint", "pnpm lint"],
    ["timeout 900 $H npx tsc", "$H npx tsc"],
    ["timeout 5", ""],
  ])("%s", (line, command) => {
    expect(withoutWrappers(line.split(" ")).join(" ")).toBe(command);
  });
});

describe("namesOnlyFiles", () => {
  const isFolder = (path: string) => ["src", ".", "./"].includes(path);
  const named = (line: string) => {
    const words = line.split(" ");
    return namesOnlyFiles(words, words[0]?.length ?? 0, /\.tsx?$/, isFolder);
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
