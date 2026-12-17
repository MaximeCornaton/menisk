import { randomUUID } from "node:crypto";
import {
  chmodSync,
  linkSync,
  lstatSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** The folder Claude Code reads its settings from: the one it is told to, else `~/.claude`. */
export const claudeFolder = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
export const claudeSettingsPath = () => join(claudeFolder(), "settings.json");

/** The file as it was read: the bytes a copy and a later comparison need, and how it is laid out. */
export interface SettingsFile {
  bytes: Buffer;
  text: string;
  mode: number;
}

/** What the settings file of Claude Code is, and whether Menisk may change it. */
export type Found =
  | { kind: "no-claude" }
  /** Not Menisk's to write: `because` is the reason, in words. */
  | { kind: "left"; because: string }
  /** `file` is undefined when Claude Code has no settings yet. */
  | { kind: "readable"; settings: unknown; file: SettingsFile | undefined };

/** A file system error on the person's file: one more reason to leave it alone. */
export const isFileSystemError = (error: unknown): error is NodeJS.ErrnoException =>
  error instanceof Error && typeof (error as NodeJS.ErrnoException).code === "string";

/** Claude Code leaves its folder behind the first time it runs: without it, there is nobody to hook. */
export function readClaudeSettings(path: string): Found {
  const folder = lstatOrNothing(dirname(path));
  if (!folder) return { kind: "no-claude" };
  // A link belongs to whoever keeps what it points to (a folder of dotfiles): never written through.
  const stat = lstatOrNothing(path);
  if (folder.isSymbolicLink() || stat?.isSymbolicLink() || (stat && !stat.isFile())) {
    return { kind: "left", because: "it is a link" };
  }
  if (!stat) return { kind: "readable", settings: {}, file: undefined };
  const bytes = readFileSync(path);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return { kind: "left", because: "it is not valid UTF-8" };
  }
  let settings: unknown;
  try {
    settings = JSON.parse(text);
  } catch {
    return { kind: "left", because: "it is not valid JSON" };
  }
  if (withoutSpacing(text) !== JSON.stringify(settings)) {
    const because = "it holds what JSON cannot give back unchanged (a large number, a key twice)";
    return { kind: "left", because };
  }
  return { kind: "readable", settings, file: { bytes, text, mode: stat.mode & 0o777 } };
}

const lstatOrNothing = (path: string) => lstatSync(path, { throwIfNoEntry: false });

/** The text without what lies between its values: the same as what JSON writes, or values were lost. */
const withoutSpacing = (text: string) => text.replace(/("(?:[^"\\]|\\.)*")|\s+/g, "$1");

export type Written = { kind: "written"; copy: string | undefined } | { kind: "moved" };

/**
 * Saves a copy of the bytes that were read, then writes the new text to a file of its own, made here
 * and removed whatever happens, and puts it in place. Just before, the file must still be what was
 * read: written by someone else meanwhile, it is `moved` and nothing is replaced.
 */
export function writeClaudeSettings(
  path: string,
  settings: unknown,
  file: SettingsFile | undefined,
): Written {
  const temporary = `${path}.menisk-${randomUUID()}.tmp`;
  try {
    // Private while it is written: the settings may hold secrets, and the mode is given at the end.
    writeFileSync(temporary, render(settings, file?.text), { flag: "wx", mode: 0o600 });
    if (file) chmodSync(temporary, file.mode);
    if (!isStill(path, file)) return { kind: "moved" };
    const copy = file ? `${path}.menisk-${stamp()}` : undefined;
    if (copy && file) writeFileSync(copy, file.bytes, { flag: "wx", mode: file.mode });
    // A new file is linked, which fails when one has appeared; an old one is replaced by a rename.
    if (file) renameSync(temporary, path);
    else linkSync(temporary, path);
    return { kind: "written", copy };
  } finally {
    rmSync(temporary, { force: true });
  }
}

function isStill(path: string, file: SettingsFile | undefined): boolean {
  if (!file) return lstatOrNothing(path) === undefined;
  try {
    return readFileSync(path).equals(file.bytes);
  } catch {
    return false;
  }
}

/** The layout the file already has: its indentation (or none), its line ends, its last newline. */
function render(settings: unknown, old: string | undefined): string {
  let text = JSON.stringify(settings, null, indentOf(old));
  if (old === undefined || /\n\s*$/.test(old)) text += "\n";
  return old?.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text;
}

function indentOf(text: string | undefined): string | number {
  if (text === undefined) return 2;
  const body = text.trim();
  if (body !== "{}" && !body.includes("\n")) return "";
  return text.match(/^\{\r?\n([ \t]+)"/)?.[1] ?? 2;
}

const stamp = () => new Date().toISOString().replace(/[-:.TZ]/g, "");
