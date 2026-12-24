import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const WORKFLOWS = join(ROOT, ".github", "workflows");
const pinned = readFileSync(join(ROOT, ".bun-version"), "utf8").trim();
const workflows = readdirSync(WORKFLOWS)
  .map((name) => readFileSync(join(WORKFLOWS, name), "utf8"))
  .join("\n");

/** What each line that names a version of Bun says of it. A container image cannot read `.bun-version`. */
const named = (yaml: string) =>
  [...yaml.matchAll(/\b(bun-version|bun-version-file|image: oven\/bun):[ \t]*(\S+)/g)].map(
    ([, key, value]) => `${key}: ${value}`,
  );

test("every workflow takes the version of Bun from .bun-version, and an image of Bun is of that version", () => {
  expect([...new Set(named(workflows))].sort()).toEqual([
    "bun-version-file: .bun-version",
    `image: oven/bun: ${pinned}`,
  ]);
});
