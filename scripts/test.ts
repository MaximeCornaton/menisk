// The one door of the tests: the whole suite (`bun scripts/test.ts`), or the files that are named
// (`bun scripts/test.ts ./tests/docs.test.ts`), with what else `bun test` takes (`-t name`), in `WORKERS` processes at
// the same time. Not part of the program.
import { NO_CACHE_IN_HOME } from "./test-env.ts";

/**
 * Most of the time of the tests is spent waiting for programs they start, so this many share a machine without slowing
 * each other, whatever its cores.
 */
const WORKERS = 4;

/** Ends the run with this program, by SIGTERM: Bun leaves what a test started when its own run gets SIGHUP. */
const stopped = new AbortController();
for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(name, () => stopped.abort());
}

const named = process.argv.slice(2);
const asked = named.length > 0 ? named : ["tests"];
const tests = Bun.spawn([process.execPath, "test", `--parallel=${WORKERS}`, ...asked], {
  env: { ...process.env, ...NO_CACHE_IN_HOME },
  stdout: "inherit",
  stderr: "inherit",
  signal: stopped.signal,
});
process.exitCode = await tests.exited;
