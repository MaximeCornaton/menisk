import { describe, expect, test } from "bun:test";
import { parseRules } from "../../src/adapters/rules-format.ts";
import { minutes, positive } from "../../src/cli/arguments.ts";
import { HELP_GROUPS } from "../../src/cli/help.ts";

test.each(["0", "-1", "two", "Infinity"])("%s is not a positive number", (value) => {
  expect(() => positive("--cost", value)).toThrow("--cost takes a positive number");
});

test("a time limit is at most a day: a longer timer would end at once", () => {
  expect(minutes("--timeout", "1440")).toBe(1440);
  expect(() => minutes("--timeout", "1441")).toThrow("at most 1440 minutes, which is 24 hours");
});

/** Numbers as JSON writes them: the same text is a value of the rules file and an argument of the command line. */
const WRITTEN = ["1", "0.5", "0", "-1", "1e999", "-1e999", "1440", "1441", "1e-320"];
const RULE = { class: "c", why: "w", match: "^c", cost: 1, timeout: 1, cached: false };

function inFile(field: "cost" | "timeout", written: string): boolean {
  const rule = JSON.stringify(RULE).replace(`"${field}":1`, `"${field}":${written}`);
  try {
    parseRules(`{"rules": [${rule}]}`);
    return true;
  } catch {
    return false;
  }
}

function onCommandLine(check: typeof positive, written: string): boolean {
  try {
    check("--option", written);
    return true;
  } catch {
    return false;
  }
}

describe("the rules file and the command line", () => {
  test.each(WRITTEN)("judge a cost of %s the same way", (written) => {
    expect(inFile("cost", written)).toBe(onCommandLine(positive, written));
  });

  test.each(WRITTEN)("judge a timeout of %s the same way", (written) => {
    expect(inFile("timeout", written)).toBe(onCommandLine(minutes, written));
  });

  test("refuse what is not finite", () => {
    expect([inFile("cost", "1e999"), inFile("timeout", "1e999")]).toEqual([false, false]);
  });
});

// Each help line is written by hand, beside the table that reads the options: neither may name one the other lacks.
test.each(HELP_GROUPS.flatMap(({ entries }) => entries))(
  "the help of $name names the options it reads",
  ({ options = "", reads = {} }) => {
    const named = [...options.matchAll(/--([a-z][a-z-]*)/g)].map(([, option]) => option);
    expect(named).toEqual(Object.keys(reads));
  },
);
