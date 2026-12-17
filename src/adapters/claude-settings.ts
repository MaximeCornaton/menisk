import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const claudeSettingsPath = () => join(homedir(), ".claude", "settings.json");

/** What the settings file of Claude Code is, and what can be done to it. */
export type Found =
  | { kind: "no-claude" }
  | { kind: "link" }
  | { kind: "not-json" }
  /** `file` is undefined when Claude Code has no settings yet. */
  | { kind: "readable"; settings: unknown; file: { text: string; mode: number } | undefined };

/** Claude Code leaves `~/.claude` behind the first time it runs: without it, there is nobody to hook. */
export function readClaudeSettings(path: string): Found {
  if (!existsSync(dirname(path))) return { kind: "no-claude" };
  const stat = lstatOrNothing(path);
  if (!stat) return { kind: "readable", settings: {}, file: undefined };
  // A link belongs to whoever keeps the file it points to (a folder of dotfiles): never written through.
  if (stat.isSymbolicLink() || !stat.isFile()) return { kind: "link" };
  const text = readFileSync(path, "utf8");
  try {
    return {
      kind: "readable",
      settings: JSON.parse(text),
      file: { text, mode: stat.mode & 0o777 },
    };
  } catch {
    return { kind: "not-json" };
  }
}

const lstatOrNothing = (path: string) => {
  try {
    return lstatSync(path);
  } catch {
    return undefined;
  }
};

/**
 * Saves a copy beside the file, then writes the new one next to it and renames it into place: an
 * interrupted write leaves the settings as they were. Returns the copy, none for a new file.
 */
export function writeClaudeSettings(
  path: string,
  settings: unknown,
  file: { text: string; mode: number } | undefined,
): string | undefined {
  const text = `${JSON.stringify(settings, null, indentOf(file?.text))}\n`;
  const temporary = `${path}.menisk.tmp`;
  writeFileSync(temporary, text, { mode: file?.mode ?? 0o600 });
  // The mode given to a new file passes through the umask, an old file's own does not.
  if (file) chmodSync(temporary, statSync(path).mode & 0o777);
  const copy = file ? `${path}.menisk-${stamp()}` : undefined;
  if (copy) copyFileSync(path, copy);
  renameSync(temporary, path);
  return copy;
}

/** The indentation the file already has, so a merge does not rewrite every line of it. */
const indentOf = (text: string | undefined): string | number =>
  text?.match(/^\{\n([ \t]+)"/)?.[1] ?? 2;

const stamp = () => new Date().toISOString().replace(/[-:.TZ]/g, "");
