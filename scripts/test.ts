// The one door of the tests: the whole suite (`bun scripts/test.ts`), or the files that are named
// (`bun scripts/test.ts ./tests/docs.test.ts`), with what else `bun test` takes (`-t name`), in `WORKERS` processes at
// the same time, with one folder for the temporary files of the whole run. Not part of the program.
import { chmodSync, lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PRIVATE_FOLDER_MODE } from "../src/adapters/private-file.ts";
import { NO_CACHE_IN_HOME } from "./test-env.ts";

/**
 * Most of the time of the tests is spent waiting for programs they start, so this many share a machine without slowing
 * each other, whatever its cores.
 */
const WORKERS = 4;

/** Ends the run with this program, by SIGTERM: Bun leaves what a test started when its own run gets SIGHUP. */
const stopped = new AbortController();
// SIGALRM is what a time limit set from outside sends (`alarm`). A program that a test detached is not stopped, and the
// folder of the run is removed under it. A signal not heard here (SIGQUIT, SIGKILL) leaves that folder.
for (const name of ["SIGINT", "SIGTERM", "SIGHUP", "SIGALRM"] as const) {
  process.on(name, () => stopped.abort());
}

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
 * Removes the folder of the run with all that the tests left in it. A program still alive may write there: a folder that
 * stays is said, and the verdict of the run stays that of its tests.
 */
function removeRunFolder(folder: string): void {
  if (removed(folder)) return;
  unseal(folder);
  if (!removed(folder)) console.error(`menisk: the temporary folder of the run is left: ${folder}`);
}

const named = process.argv.slice(2);
const asked = named.length > 0 ? named : ["tests"];
// What the tests and the programs they start make with `tmpdir` goes here, so that no run leaves any of it.
const temporary = mkdtempSync(join(tmpdir(), "menisk-tests-"));
try {
  const tests = Bun.spawn([process.execPath, "test", `--parallel=${WORKERS}`, ...asked], {
    env: { ...process.env, ...NO_CACHE_IN_HOME, TMPDIR: temporary },
    stdout: "inherit",
    stderr: "inherit",
    signal: stopped.signal,
  });
  process.exitCode = await tests.exited;
} finally {
  removeRunFolder(temporary);
}
