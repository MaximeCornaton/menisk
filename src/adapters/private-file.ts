import { randomUUID } from "node:crypto";
import { linkSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { isFileSystemError } from "./file-system-error.ts";

/** A file that only its owner reads and writes. */
export const PRIVATE_MODE = 0o600;
/** A folder that only its owner enters. */
export const PRIVATE_FOLDER_MODE = 0o700;

/** Makes the folder that holds a private file of Menisk, and the ones above it that are missing: the person's alone. */
export function makePrivateFolderOf(path: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: PRIVATE_FOLDER_MODE });
}

/**
 * Writes `content` to a file of its own beside `path`, private from its first byte, gives its name to `use`, and
 * removes it whatever happens. Whatever `use` links to its place is whole when it appears there.
 */
export function withTemporaryFile<Result>(
  path: string,
  content: string | Uint8Array,
  use: (temporary: string) => Result,
): Result {
  const temporary = `${path}.menisk-${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, content, { flag: "wx", mode: PRIVATE_MODE });
    return use(temporary);
  } finally {
    rmSync(temporary, { force: true });
  }
}

/** Puts the file at its place unless something is there already, which is never replaced: false then. */
export function linkIfAbsent(temporary: string, path: string): boolean {
  try {
    linkSync(temporary, path);
    return true;
  } catch (error) {
    if (isFileSystemError(error) && error.code === "EEXIST") return false;
    throw error;
  }
}

/**
 * Writes a private file once, atomically: it is whole when it appears, and of several processes that make it
 * at the same time exactly one wins. False when another had made it.
 */
export function writePrivateOnce(path: string, content: string | Uint8Array): boolean {
  return withTemporaryFile(path, content, (temporary) => linkIfAbsent(temporary, path));
}
