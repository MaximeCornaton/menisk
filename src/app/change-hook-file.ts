import {
  deleteHookFile,
  isFileSystemError,
  readHookFile,
  writeHookFile,
} from "../adapters/hook-file.ts";
import type { Settings, Unusable } from "../domain/hook-file.ts";

/** What became of the settings; `copy` is the one kept before a change, none when there was nothing to keep. */
export type Change<Said extends { status: string }> =
  | (Said & { copy: string | undefined })
  | { status: "no-agent" }
  | { status: "left"; because: string; at?: string };

/** The file changed between the read and the write by another process: look again, a few times. */
const ATTEMPTS = 3;

/** What an edit gives: the settings, and whether the file goes whole, because it was Menisk's and holds nothing else. */
type Edited<Said> = (Said & { settings: Settings; erase?: boolean }) | Unusable;

/**
 * Applies one edit of the settings. An edit that returns the settings it was given changes nothing:
 * no write, no copy. Whatever the file system refuses is one more reason to leave the file alone.
 */
export function changeHookFile<Said extends { status: string }>(
  path: string,
  agentFolder: string,
  edit: (settings: unknown) => Edited<Said>,
): Change<Said> {
  try {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const found = readHookFile(path, agentFolder);
      if (found.kind === "no-agent") return { status: "no-agent" };
      if (found.kind === "left")
        return { status: "left", because: found.because, ...(found.at ? { at: found.at } : {}) };
      const edited = edit(found.settings);
      if (!("settings" in edited)) {
        return { status: "left", because: "its hooks are in a shape Menisk does not merge into" };
      }
      const { settings, erase, ...said } = edited;
      if (settings === found.settings) return { ...(said as unknown as Said), copy: undefined };
      const written =
        erase && found.file
          ? deleteHookFile(path, found.file, agentFolder)
          : writeHookFile(path, settings, found.file);
      if (written.kind === "written") return { ...(said as unknown as Said), copy: written.copy };
    }
    return { status: "left", because: "it kept changing while Menisk worked on it" };
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    return { status: "left", because: `the system refuses it (${error.code})` };
  }
}
