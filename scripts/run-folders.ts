// The temporary folder of one run of the tests: how it is made, how it is removed, and how the folders of runs that
// ended without removing theirs (killed by a signal the door does not hear, a crash) are known and removed. Each is
// named after the process of its door, and a run is over when the system says that process is: never by its age. Not
// part of the program.
import { chmodSync, lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PRIVATE_FOLDER_MODE } from "../src/adapters/private-file.ts";
import { livingAmong, thisProcess } from "../src/adapters/processes.ts";
import { identityIn, type ProcessIdentity, textOf } from "../src/domain/processes.ts";

const PREFIX = "menisk-tests-";
/** Stands in a name for the colons of a process as `textOf` writes it: a `PATH` that a test makes splits at a colon. */
const FOR_A_COLON = "_";
/** A folder of a run: the prefix, the process of its door, and what `mkdtemp` adds. */
const RUN_FOLDER = new RegExp(`^${PREFIX}(\\d+${FOR_A_COLON}.+)${FOR_A_COLON}[^${FOR_A_COLON}]*$`);

/** What the name of the folder of a run starts with, its door being this process. */
export const runFolderPrefix = (door: ProcessIdentity): string =>
  `${PREFIX}${textOf(door).replaceAll(":", FOR_A_COLON)}${FOR_A_COLON}`;

/** Undefined for a name that is not of a run. */
function doorOf(name: string): ProcessIdentity | undefined {
  const written = RUN_FOLDER.exec(name)?.[1];
  return written === undefined ? undefined : identityIn(written.replaceAll(FOR_A_COLON, ":"));
}

/** Makes in `parent` the folder of the run of this process. */
export const makeRunFolder = (parent: string): string =>
  mkdtempSync(join(parent, runFolderPrefix(thisProcess())));

/**
 * Gives back to its owner every folder of a tree: a test may leave one sealed, and what it holds could not be removed.
 * A link that stands where it looks is not followed. What cannot be opened, or is gone meanwhile, is passed over: the
 * removal that follows tells what stays.
 */
function unseal(folder: string): void {
  try {
    if (!lstatSync(folder).isDirectory()) return;
    chmodSync(folder, PRIVATE_FOLDER_MODE);
    for (const entry of readdirSync(folder)) unseal(join(folder, entry));
  } catch {}
}

/**
 * Removes a tree, and says whether it is gone. It is looked at afterwards: Bun ends a forced removal with no error and
 * the tree still there when an entry vanishes under it.
 */
function removed(folder: string): boolean {
  try {
    rmSync(folder, { recursive: true, force: true });
    return lstatSync(folder, { throwIfNoEntry: false }) === undefined;
  } catch {
    return false;
  }
}

/**
 * Removes the folder of a run with all that the tests left in it. A program still alive may write there: a folder that
 * stays is said, and the verdict of the run stays that of its tests.
 */
export function removeRunFolder(folder: string): void {
  if (removed(folder)) return;
  unseal(folder);
  if (!removed(folder)) console.error(`menisk: a temporary folder of a run is left: ${folder}`);
}

/** A folder, not a link to one, that this user owns. */
function isFolderOf(user: number, path: string): boolean {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  return stat?.uid === user && stat.isDirectory();
}

/**
 * Removes from `parent` the folders of the runs of `user` that are over. Another user's are not looked at: macOS does not
 * describe their processes, which would read as ended. Several doors may do this at once.
 */
export function removeEndedRunFolders(parent: string, user: number): void {
  const runs = readdirSync(parent).flatMap((name) => {
    const door = doorOf(name);
    const folder = join(parent, name);
    return door !== undefined && isFolderOf(user, folder) ? [{ folder, door }] : [];
  });
  const lives = livingAmong(runs.map(({ door }) => door));
  for (const { folder, door } of runs) if (!lives(door)) removeRunFolder(folder);
}
