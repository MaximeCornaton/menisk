import {
  isFileSystemError,
  readClaudeSettings,
  writeClaudeSettings,
} from "../adapters/claude-settings.ts";
import type { Settings, Unusable } from "../domain/claude-hook.ts";

/** What became of the settings; `copy` is the one kept before a change, none when there was nothing to keep. */
export type Change<Said extends { status: string }> =
  | (Said & { copy: string | undefined })
  | { status: "no-claude" }
  | { status: "left"; because: string };

/** The file changed between the read and the write by another process: look again, a few times. */
const ATTEMPTS = 3;

/**
 * Applies one edit of the settings. An edit that returns the settings it was given changes nothing:
 * no write, no copy. Whatever the file system refuses is one more reason to leave the file alone.
 */
export function changeClaudeSettings<Said extends { status: string }>(
  path: string,
  edit: (settings: unknown) => (Said & { settings: Settings }) | Unusable,
): Change<Said> {
  try {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const found = readClaudeSettings(path);
      if (found.kind === "no-claude") return { status: "no-claude" };
      if (found.kind === "left") return { status: "left", because: found.because };
      const edited = edit(found.settings);
      if (!("settings" in edited)) {
        return { status: "left", because: "its hooks are in a shape Menisk does not merge into" };
      }
      const { settings, ...said } = edited;
      if (settings === found.settings) return { ...(said as unknown as Said), copy: undefined };
      const written = writeClaudeSettings(path, settings, found.file);
      if (written.kind === "written") return { ...(said as unknown as Said), copy: written.copy };
    }
    return { status: "left", because: "it kept changing while Menisk worked on it" };
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    return { status: "left", because: `the system refuses it (${error.code})` };
  }
}
