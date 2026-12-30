import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const GITHUB = join(ROOT, ".github");
const pinned = readFileSync(join(ROOT, ".bun-version"), "utf8").trim();
/** The workflows and the actions of the repository, as one text. */
const workflows = [...new Bun.Glob("**/*.yml").scanSync(GITHUB)]
  .map((name) => readFileSync(join(GITHUB, name), "utf8"))
  .join("\n");

/** Every text of the workflows that a pattern matches. */
const found = (pattern: RegExp) => [...workflows.matchAll(pattern)].map(([text]) => text);

// Every job that runs Bun goes through .github/actions/setup-bun.
test("one step sets up Bun, and it reads .bun-version", () => {
  expect(found(/oven-sh\/setup-bun@/g)).toHaveLength(1);
  expect(found(/\bbun-version(?:-file)?:[ \t]*\S+/g)).toEqual(["bun-version-file: .bun-version"]);
});

// A container image cannot read `.bun-version`.
test("every image of Bun is of that version", () => {
  expect([...new Set(found(/oven\/bun(?![\w-])[^\s"']*/g))]).toEqual([`oven/bun:${pinned}`]);
});
