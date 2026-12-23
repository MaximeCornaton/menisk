// The record of waits on the file system: one day file for each act kind, only ever appended to, and unlinked when
// old. No lock and no rewrite: one append is one write, so processes never tear each other's lines.

import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  encodeLine,
  expiredFiles,
  fileOf,
  type HistogramLine,
  isFull,
  outdatedFolders,
  type WaitRecord,
} from "../domain/wait-record.ts";
import { isFileSystemError } from "./file-system-error.ts";

/** Makes the folder of the record only: with no folder of Menisk above it, it fails, and nothing is created. */
function makeFolder(folder: string): void {
  try {
    mkdirSync(folder, { mode: 0o700 });
  } catch (error) {
    if (!isFileSystemError(error) || error.code !== "EEXIST") throw error;
  }
}

function append(folder: string, line: HistogramLine): void {
  const file = join(folder, fileOf(line));
  const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
  if (!isFull(size)) appendFileSync(file, encodeLine(line), { mode: 0o600 });
}

/** The entries of a folder, none when it cannot be read. */
function entriesOf(folder: string) {
  try {
    return readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** Removes each of the paths on its own: one that another process removed, or that cannot go, stops no other. */
function removeEach(paths: readonly string[], remove: (path: string) => void): void {
  for (const path of paths) {
    try {
      remove(path);
    } catch {
      // The next write tries again.
    }
  }
}

/** Removes the day files that are out of the window, and the folders of older versions of the record. */
function prune(folder: string, today: number): void {
  const names = entriesOf(folder).map(({ name }) => name);
  removeEach(
    expiredFiles(names, today).map((name) => join(folder, name)),
    unlinkSync,
  );
  const home = dirname(folder);
  const folders = entriesOf(home)
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name);
  removeEach(
    outdatedFolders(folders).map((name) => join(home, name)),
    (path) => rmSync(path, { recursive: true }),
  );
}

export function fileWaitRecord(folder: string): WaitRecord {
  return {
    add(lines) {
      try {
        makeFolder(folder);
        for (const line of lines) append(folder, line);
      } catch {
        return;
      }
      // Appended first: what was counted is never lost to a failure of the prune, and `today` is what was written.
      prune(folder, Math.max(...lines.map(({ day }) => day)));
    },
  };
}
