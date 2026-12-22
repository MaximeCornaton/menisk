import { chmodSync } from "node:fs";
import { onWindows } from "./platform.ts";

/** Everyone (the well-known SID): a deny for it holds for the owner and for administrators too. */
const EVERYONE = "*S-1-1-0";
/** Write data and append data: what makes a file in a folder, or a folder in it. */
const FOLDER_DENIED = "WD,AD";
/** Every write right of a file. */
const FILE_DENIED = "W";
const FOLDER_MODE = { denied: 0o500, back: 0o700 };
const FILE_MODE = { denied: 0o444, back: 0o600 };

const icacls = (...args: string[]) => {
  const run = Bun.spawnSync(["icacls", ...args]);
  if (!run.success) throw new Error(`icacls ${args.join(" ")}: ${run.stderr.toString()}`);
};

/**
 * Makes a folder or a file that its own owner cannot write (chmod on POSIX, a deny entry on Windows, where
 * the bits of the mode say nothing), and gives what puts it back: call it in a `finally`.
 */
export function unwritable(path: string, kind: "folder" | "file"): () => void {
  if (!onWindows) {
    const mode = kind === "folder" ? FOLDER_MODE : FILE_MODE;
    chmodSync(path, mode.denied);
    return () => chmodSync(path, mode.back);
  }
  icacls(path, "/deny", `${EVERYONE}:(${kind === "folder" ? FOLDER_DENIED : FILE_DENIED})`);
  return () => icacls(path, "/remove:d", EVERYONE);
}
