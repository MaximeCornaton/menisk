import { Database } from "bun:sqlite";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { onWindows } from "./platform.ts";

/**
 * What a test has the system refuse, to the very owner of a file: chmod on POSIX, a deny entry or a held file on
 * Windows, where the bits of the mode say nothing. Each gives what puts it back: call it in a `finally`.
 */

/** Everyone (the well-known SID): a deny for it holds for the owner and for administrators too. */
const EVERYONE = "*S-1-1-0";
/** Write data and append data: what makes a file in a folder, or a folder in it. */
const FOLDER_DENIED = "WD,AD";
/** Every write right of a file. */
const FILE_DENIED = "W";
/** Read data. */
const READ_DENIED = "RD";
const FOLDER_MODE = { denied: 0o500, back: 0o700 };
const FILE_MODE = { denied: 0o444, back: 0o600 };
const UNREADABLE_MODE = 0;
/** The database that holds a folder: Windows removes no file that SQLite has open. */
const HOLDING_FILE = "held.db";

const icacls = (...args: string[]) => {
  const run = Bun.spawnSync(["icacls", ...args]);
  if (!run.success) throw new Error(`icacls ${args.join(" ")}: ${run.stderr.toString()}`);
};

function changed(path: string, mode: { denied: number; back: number }, denied: string): () => void {
  if (!onWindows) {
    chmodSync(path, mode.denied);
    return () => chmodSync(path, mode.back);
  }
  icacls(path, "/deny", `${EVERYONE}:(${denied})`);
  return () => icacls(path, "/remove:d", EVERYONE);
}

/** A folder or a file that cannot be written. */
export function unwritable(path: string, kind: "folder" | "file"): () => void {
  return kind === "folder"
    ? changed(path, FOLDER_MODE, FOLDER_DENIED)
    : changed(path, FILE_MODE, FILE_DENIED);
}

/** A file that cannot be read. */
export function unreadable(file: string): () => void {
  return changed(file, { denied: UNREADABLE_MODE, back: FILE_MODE.back }, READ_DENIED);
}

/** A folder whose content cannot all be removed. */
export function unremovable(folder: string): () => void {
  if (!onWindows) return changed(folder, FOLDER_MODE, FOLDER_DENIED);
  const held = new Database(join(folder, HOLDING_FILE), { create: true });
  held.run("create table held (id integer)");
  return () => held.close();
}
