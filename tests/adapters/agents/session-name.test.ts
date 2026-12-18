import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sessionName } from "../../../src/adapters/agents/index.ts";

let folder: string;
let before: string | undefined;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-sessions-"));
  mkdirSync(join(folder, "sessions"));
  before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = folder;
});
afterEach(() => {
  if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = before;
  rmSync(folder, { recursive: true, force: true });
});

test("a session is called what its agent calls it", () => {
  writeFileSync(
    join(folder, "sessions", "42.json"),
    JSON.stringify({ name: " payment refactor " }),
  );
  expect(sessionName(42)).toBe("payment refactor");
});

test("absence, garbage and an empty name are tolerated: the answer is no name", () => {
  writeFileSync(join(folder, "sessions", "1.json"), "{ nope");
  writeFileSync(join(folder, "sessions", "2.json"), JSON.stringify({ name: "  " }));
  writeFileSync(join(folder, "sessions", "3.json"), JSON.stringify({ name: 7 }));
  expect([sessionName(1), sessionName(2), sessionName(3), sessionName(99)]).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});
