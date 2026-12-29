import { describe, expect, test } from "bun:test";
import { NormalLine } from "../../src/domain/command-line.ts";
import { keepsPass } from "../../src/domain/pass.ts";
import type { Rule } from "../../src/domain/rule.ts";

const CHECK: Rule = {
  class: "check",
  why: "reason",
  match: /^/,
  cost: 1,
  timeout: 10,
  cached: true,
};

const keeps = (line: string | readonly string[], rule: Rule = CHECK) =>
  keepsPass(rule, NormalLine.of(typeof line === "string" ? line.split(" ") : line));

describe("a pass is kept for a key that says what was checked", () => {
  test.each([
    "bun run check",
    "bun run typecheck:fast",
    "nice -n 5 bun run check",
    "env A=1 bun run typecheck:fast",
    "timeout 600 bun run check",
    "uv run --with-requirements a.txt pytest",
    "nice /opt/bin/pytest",
    "timeout 600 /opt/bin/uv run pytest",
    "env CI=1 /usr/bin/nice bun run check",
  ])("%s", (line) => {
    expect(keeps(line)).toBe(true);
  });

  test("and only for a rule that is cached", () => {
    expect(keeps("bun run check", { ...CHECK, cached: false })).toBe(false);
  });

  // Each of these has a word the key cannot state, or a folder other than the one the key is made in.
  test.each([
    ["words the line reads from its input", "xargs bun run check"],
    ["a find", "find . -exec bun run check {} +"],
    ["a parallel", "parallel -j 1 bun run check ::: a"],
    ["a variable of the shell", "bun run check $FILES"],
    ["a substitution", "bun run check $(git diff)"],
    ["a home", "bun run check ~/a"],
    ["a variable env expands itself", "env A=$X bun run check"],
    ["a folder env moves to", "env -C d bun run typecheck:fast"],
    ["a tool found elsewhere", "env PATH=/other bun run check"],
    ["a shell", "sh -c check"],
    ["a file its launcher reads elsewhere", "uv run --with-requirements ../a.txt pytest"],
    ["one after `=`", "uv run --with-requirements=/a.txt pytest"],
    ["one glued to a letter", "uv run -w../a pytest"],
    ["one that a wrapper inside another reads", "nice uv run --with-requirements ../a.txt pytest"],
  ])("never for %s", (_, line) => {
    expect(keeps(line)).toBe(false);
  });

  test("never for a variable that holds a line of options", () => {
    expect(keeps(["env", "PYTEST_ADDOPTS=--rootdir /x", "pytest"])).toBe(false);
    expect(keeps(["env", "PYTEST_ADDOPTS=-q", "pytest"])).toBe(true);
  });

  test("never for a launcher in the text env splits, that reads elsewhere", () => {
    expect(keeps(["env", "-S", "uv run --with-requirements ../a.txt pytest"])).toBe(false);
    expect(keeps(["env", "-S", "uv run --with-requirements a.txt pytest"])).toBe(true);
  });

  test("never for a variable that env expands in the text it splits", () => {
    expect(keeps(["env", "-S", "A=$X bun run check"])).toBe(false);
  });
});
