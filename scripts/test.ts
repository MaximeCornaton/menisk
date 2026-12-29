// The one door of the tests: the whole suite (`bun scripts/test.ts`), or the files that are named
// (`bun scripts/test.ts ./tests/docs.test.ts`), with what else `bun test` takes (`-t name`), in `WORKERS` processes at
// the same time, with one folder for the temporary files of the whole run. Not part of the program.
import { chmodSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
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
// SIGALRM is what a time limit set from outside sends (`alarm`).
for (const name of ["SIGINT", "SIGTERM", "SIGHUP", "SIGALRM"] as const) {
  process.on(name, () => stopped.abort());
}

/** Gives back to its owner every folder of a tree: a test may leave one sealed, and what it holds could not be removed. */
function unseal(folder: string): void {
  chmodSync(folder, PRIVATE_FOLDER_MODE);
  for (const entry of readdirSync(folder, { withFileTypes: true }))
    if (entry.isDirectory()) unseal(join(folder, entry.name));
}

/**
 * Removes the folder of the run with all that the tests left in it. A program still alive may write there: what cannot
 * be removed is said, and the verdict of the run stays that of its tests.
 */
function removeRunFolder(folder: string): void {
  try {
    unseal(folder);
    rmSync(folder, { recursive: true, force: true });
  } catch (error) {
    console.error(`menisk: the temporary folder of the run is left: ${String(error)}`);
  }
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
