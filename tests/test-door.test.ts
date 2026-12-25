import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-door-"));
});
afterEach(() => rmSync(folder, { recursive: true }));

test("bun test run by hand is refused at once, with the command to use", () => {
  // A file of its own, which passes: without the refusal the run would succeed.
  const file = join(folder, "passes.test.ts");
  writeFileSync(file, 'import { test } from "bun:test";\ntest("passes", () => {});\n');
  const run = Bun.spawnSync([process.execPath, "test", file], {
    cwd: ROOT,
    // This run is a worker of the door: one started by hand is told nothing of the kind.
    env: { ...process.env, BUN_TEST_WORKER_ID: undefined },
  });
  expect(run.stderr.toString()).toContain("menisk: run the tests with bun scripts/test.ts");
  expect(run.exitCode).toBe(1);
});
