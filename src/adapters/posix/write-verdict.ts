import { accessSync, constants } from "node:fs";
import type { WriteVerdict } from "../../domain/write-verdict.ts";
import { isFileSystemError } from "../file-system-error.ts";

/** The codes of `access` that say a write is refused: the rights, and a read-only mount. */
const ACCESS_VERDICT: ReadonlyMap<string, WriteVerdict> = new Map([
  ["EACCES", "refused"],
  ["EPERM", "refused"],
  ["EROFS", "refused"],
]);

/**
 * What macOS and Linux say of writing a path, asked of `access`, which writes nothing. It does not see a sandbox that
 * refuses only the creation of files (Landlock, a macOS profile): there the first write says it.
 */
export function writeVerdict(path: string): WriteVerdict {
  try {
    accessSync(path, constants.W_OK);
  } catch (error) {
    if (isFileSystemError(error)) return ACCESS_VERDICT.get(error.code) ?? "unknown";
  }
  return "unknown";
}
