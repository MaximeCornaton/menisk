import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DOOR_MARK } from "../scripts/test-mark.ts";
import { readSourceTree } from "./source-tree.ts";

const ROOT = join(import.meta.dir, "..");

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-door-"));
});
afterEach(() => rmSync(folder, { recursive: true }));

test.each([
  ["run by hand", { [DOOR_MARK]: undefined }],
  ["with an empty mark", { [DOOR_MARK]: "" }],
  // What this test run holds: the mark of its door, which is not the parent of this one.
  ["that a test starts", {}],
])("bun test %s is refused at once, with the command to use", (_, given) => {
  // A file of its own, which passes: without the guard the run would succeed.
  const file = join(folder, "passes.test.ts");
  writeFileSync(file, 'import { test } from "bun:test";\ntest("passes", () => {});\n');
  const run = Bun.spawnSync([process.execPath, "test", file], {
    cwd: ROOT,
    env: { ...process.env, ...given },
  });
  expect(run.stderr.toString()).toContain("menisk: run the tests with bun scripts/test.ts");
  expect(run.exitCode).toBe(1);
});

test("only the door of the tests sets its mark", () => {
  const { files } = readSourceTree(ROOT, "the repository", (name) =>
    /^(?:(?:src|scripts|tests|site|\.github)\/.*\.(?:ts|sh|py|yml)|[^/]+\.(?:json|toml|sh))$/.test(
      name,
    ),
  );
  const holding = (text: string) =>
    files
      .filter(({ source }) => source.includes(text))
      .map(({ name }) => name)
      .sort();
  expect(holding("DOOR_MARK")).toEqual([
    "scripts/test-guard.ts",
    "scripts/test-mark.ts",
    "scripts/test.ts",
    "tests/test-door.test.ts",
  ]);
  expect(holding(DOOR_MARK)).toEqual(["scripts/test-mark.ts"]);
});
