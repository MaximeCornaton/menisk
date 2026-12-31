import { randomUUID } from "node:crypto";
import { chmodSync, linkSync, lstatSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { quietly } from "../domain/quietly.ts";
import { isFileSystemError } from "./file-system-error.ts";

/** A file that only its owner reads and writes. */
export const PRIVATE_MODE = 0o600;
/** A folder that only its owner enters. */
export const PRIVATE_FOLDER_MODE = 0o700;
/** What a mode gives to the group and to the others. */
const OTHERS_ACCESS = 0o077;

/**
 * Makes the folder that holds a private file of Menisk, and the ones above it that are missing: the person's alone.
 * That folder is Menisk's own, so one already there is closed to others too. It is what keeps the files in it private:
 * nobody who cannot enter it opens one, whatever the mode of the file.
 */
export function makePrivateFolderOf(path: string): void {
  const folder = dirname(path);
  mkdirSync(folder, { recursive: true, mode: PRIVATE_FOLDER_MODE });
  // Another owner, or a file system without modes: the command goes on.
  quietly(() => closeToOthers(folder));
}

/** Takes back what others may do, and grants nothing. A link leads to a folder the person chose, left as they set it. */
function closeToOthers(folder: string): void {
  const stat = lstatSync(folder);
  if (stat.isDirectory() && stat.mode & OTHERS_ACCESS) {
    chmodSync(folder, stat.mode & ~OTHERS_ACCESS);
  }
}

/**
 * What the name of each file Menisk puts beside `file` starts with, a copy of it as a write in progress: who makes one
 * and who looks for one read it here.
 */
export const besideNameOf = (file: string) => `${file}.menisk-`;

/** What the name of a write in progress ends with, which tells it from a copy. */
const IN_PROGRESS = ".tmp";

export const isWriteInProgress = (name: string) => name.endsWith(IN_PROGRESS);

/**
 * Writes `content` to a file of its own beside `path`, private from its first byte, gives its name to `use`, and
 * removes it whatever happens. Whatever `use` links to its place is whole when it appears there.
 */
export function withTemporaryFile<Result>(
  path: string,
  content: string | Uint8Array,
  use: (temporary: string) => Result,
): Result {
  const temporary = `${besideNameOf(path)}${randomUUID()}${IN_PROGRESS}`;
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
