// The one door of the tests: the whole suite (`bun scripts/test.ts`), or the files that are named
// (`bun scripts/test.ts ./tests/docs.test.ts`), with what else `bun test` takes (`-t name`), in `WORKERS` processes at
// the same time, with one folder for the temporary files of the whole run (`run-folders.ts`). Not part of the program.
import { tmpdir, userInfo } from "node:os";
import { makeRunFolder, removeEndedRunFolders, removeRunFolder } from "./run-folders.ts";
import { NO_CACHE_IN_HOME } from "./test-env.ts";

/**
 * Most of the time of the tests is spent waiting for programs they start, so this many share a machine without slowing
 * each other, whatever its cores.
 */
const WORKERS = 4;

/** Ends the run with this program, by SIGTERM: Bun leaves what a test started when its own run gets SIGHUP. */
const stopped = new AbortController();
// SIGALRM is what a time limit set from outside sends (`alarm`). A program that a test detached is not stopped, and the
// folder of the run is removed under it. A signal not heard here (SIGQUIT, SIGKILL) leaves that folder to the next door.
for (const name of ["SIGINT", "SIGTERM", "SIGHUP", "SIGALRM"] as const) {
  process.on(name, () => stopped.abort());
}

const named = process.argv.slice(2);
const asked = named.length > 0 ? named : ["tests"];
removeEndedRunFolders(tmpdir(), userInfo().uid);
// What the tests and the programs they start make with `tmpdir` goes here, so that no run leaves any of it.
const temporary = makeRunFolder(tmpdir());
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
