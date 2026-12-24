import { Database } from "bun:sqlite";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { bun, WAIT } from "./children.ts";
import { onWindows } from "./platform.ts";

/**
 * What a test has the system refuse, to the very owner of a file: chmod on POSIX, a deny entry or a held file on
 * Windows, where the bits of the mode say nothing. Each gives what puts it back: call it in a `finally`.
 */

/** Everyone (the well-known SID): a deny for it holds for the owner and for administrators too. */
const EVERYONE = "*S-1-1-0";
/**
 * Write data and append data: what writes a file, or makes a file or a folder in a folder. Never `W`, which takes
 * from a file the right to be read with it.
 */
const WRITE_DENIED = "WD,AD";
/** Read data. */
const READ_DENIED = "RD";
const FOLDER_MODE = { denied: 0o500, back: 0o700 };
const FILE_MODE = { denied: 0o444, back: 0o600 };
const UNREADABLE_MODE = 0;
const MODES = { folder: FOLDER_MODE, file: FILE_MODE };
/** `GENERIC_READ`, `FILE_SHARE_READ` and `OPEN_EXISTING` of `CreateFileW`. */
const READ_ACCESS = 0x80000000;
const SHARE_READING = 0x1;
const OPEN_EXISTING = 3;
// On Windows a process that holds the backup privilege turned on reads and lists what is denied to it, as root does on
// POSIX: an administrator's Git Bash turns it on for all it starts. `unreadable` denies nothing there.
/** The system code of a read that is refused: Windows says `EPERM` where POSIX says `EACCES`. */
export const READ_REFUSED = onWindows ? "EPERM" : "EACCES";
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

type Kind = keyof typeof MODES;

/** A folder or a file that cannot be written. */
export function unwritable(path: string, kind: Kind): () => void {
  return changed(path, MODES[kind], WRITE_DENIED);
}

/** A file that cannot be read, or a folder that cannot be listed. */
export function unreadable(path: string, kind: Kind): () => void {
  return changed(path, { denied: UNREADABLE_MODE, back: MODES[kind].back }, READ_DENIED);
}

/** A file that another process holds and lets others only read (`FILES_CAN_BE_HELD`): gives what ends that process. */
export async function heldAgainstWriting(file: string): Promise<() => Promise<void>> {
  const script = `
    const { dlopen, FFIType: t, ptr } = await import("bun:ffi");
    const { symbols } = dlopen("kernel32.dll", {
      CreateFileW: { args: [t.ptr, t.u32, t.u32, t.ptr, t.u32, t.u32, t.u64], returns: t.i64 },
    });
    const name = Buffer.from(${JSON.stringify(`${file}\0`)}, "utf16le");
    const handle = symbols.CreateFileW(ptr(name), ${READ_ACCESS}, ${SHARE_READING}, null, ${OPEN_EXISTING}, 0, 0n);
    console.log(handle === -1n ? "refused" : "held");
    ${WAIT}`;
  const holder = Bun.spawn(bun(script), { stdout: "pipe", stderr: "inherit" });
  const release = async () => {
    holder.kill();
    await holder.exited;
  };
  const said = new TextDecoder().decode((await holder.stdout.getReader().read()).value).trim();
  if (said === "held") return release;
  await release();
  throw new Error(`${file} was not held: ${said}`);
}

/** A folder whose content cannot all be removed. */
export function unremovable(folder: string): () => void {
  if (!onWindows) return changed(folder, FOLDER_MODE, WRITE_DENIED);
  const held = new Database(join(folder, HOLDING_FILE), { create: true });
  held.run("create table held (id integer)");
  return () => held.close();
}
