import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readClaudeSettings, writeClaudeSettings } from "../../src/adapters/claude-settings.ts";

let root: string;
let path: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-claude-"));
  path = join(root, ".claude", "settings.json");
});
afterEach(() => rmSync(root, { recursive: true }));

const folder = () => readdirSync(join(root, ".claude")).sort();

test("without a .claude folder there is no Claude Code, and none is made", () => {
  expect(readClaudeSettings(path)).toEqual({ kind: "no-claude" });
  expect(readdirSync(root)).toEqual([]);
});

test("a .claude folder without settings reads as empty settings", () => {
  mkdirSync(join(root, ".claude"));
  expect(readClaudeSettings(path)).toEqual({ kind: "readable", settings: {}, file: undefined });
});

test("a file that is not JSON, and a link, are told apart from settings", () => {
  mkdirSync(join(root, ".claude"));
  writeFileSync(path, '{ "hooks": ');
  expect(readClaudeSettings(path)).toEqual({ kind: "not-json" });
  rmSync(path);
  writeFileSync(join(root, "dotfiles.json"), "{}");
  symlinkSync(join(root, "dotfiles.json"), path);
  expect(readClaudeSettings(path)).toEqual({ kind: "link" });
});

test("a change saves the file as it was, keeps its indentation and mode, and leaves nothing else", () => {
  mkdirSync(join(root, ".claude"));
  const before = '{\n    "model": "sonnet"\n}\n';
  writeFileSync(path, before, { mode: 0o640 });
  const found = readClaudeSettings(path);
  if (found.kind !== "readable") throw new Error("not readable");
  const copy = writeClaudeSettings(path, { model: "sonnet", hooks: {} }, found.file);
  expect(readFileSync(copy ?? "", "utf8")).toBe(before);
  expect(readFileSync(path, "utf8")).toBe('{\n    "model": "sonnet",\n    "hooks": {}\n}\n');
  expect(statSync(path).mode & 0o777).toBe(0o640);
  expect(folder()).toHaveLength(2);
});

test("a settings file made here is private and has no copy", () => {
  mkdirSync(join(root, ".claude"));
  expect(writeClaudeSettings(path, { a: 1 }, undefined)).toBeUndefined();
  expect(readFileSync(path, "utf8")).toBe('{\n  "a": 1\n}\n');
  expect(statSync(path).mode & 0o777).toBe(0o600);
  expect(folder()).toEqual(["settings.json"]);
});
