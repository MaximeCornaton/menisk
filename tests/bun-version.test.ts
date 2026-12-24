import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const WORKFLOWS = join(ROOT, ".github", "workflows");
const pinned = readFileSync(join(ROOT, ".bun-version"), "utf8").trim();
const workflows = readdirSync(WORKFLOWS)
  .map((name) => readFileSync(join(WORKFLOWS, name), "utf8"))
  .join("\n");

/** Every text of the workflows that a pattern matches. */
const found = (pattern: RegExp) => [...workflows.matchAll(pattern)].map(([text]) => text);

test("every step that sets up Bun reads .bun-version", () => {
  const steps = found(/setup-bun@/g);
  expect(steps.length).toBeGreaterThan(0);
  expect(found(/\bbun-version(?:-file)?:[ \t]*\S+/g)).toEqual(
    steps.map(() => "bun-version-file: .bun-version"),
  );
});

// A container image cannot read `.bun-version`.
test("every image of Bun is of that version", () => {
  expect([...new Set(found(/oven\/bun(?![\w-])[^\s"']*/g))]).toEqual([`oven/bun:${pinned}`]);
});
