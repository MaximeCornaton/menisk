import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseJson } from "../src/domain/json.ts";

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

/**
 * Allocations between two collections of the runtime, each tried: which of them has one finalize while a call waits
 * moves with the system and with what the process was given, and a single one can miss the fault.
 */
const BETWEEN_COLLECTIONS = Array.from({ length: 20 }, (_, index) => index + 1);

/** What the program says of itself, run with a collection every `allocations`. */
async function collecting(allocations: number): Promise<unknown> {
  const child = Bun.spawn(
    [process.execPath, join(import.meta.dir, "finalized-during-spawn-sync.ts")],
    {
      env: { ...process.env, BUN_JSC_slowPathAllocsBetweenGCs: String(allocations) },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [output, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  expect(code).toBe(0);
  return parseJson(output);
}

// The one fact of the version that the tests need of it (see the program it runs): an older Bun, in `.bun-version` or
// on this machine, fails here in a few seconds instead of stopping a test of the suite once in many runs.
test("a spawnSync sees its child end, whatever was finalized while the one before waited", async () => {
  const runs = await Promise.all(BETWEEN_COLLECTIONS.map(collecting));
  for (const run of runs)
    expect(run).toMatchObject({ output: "ended\n", exitedDueToTimeout: false });
  // A run that collected nothing proves nothing. That the others meet the fault is known from Bun 1.4.2, red here.
  expect(runs).toContainEqual(expect.objectContaining({ collected: 3 }));
});
