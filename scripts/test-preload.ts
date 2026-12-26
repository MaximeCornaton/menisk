// Loaded by every `bun test` run from the root of the repository (`bunfig.toml`). It gives every test its one limit of
// time. Only a worker of `--parallel` loads it again for each file: any other run would be left with the 5 s of Bun
// after its first file, which ends the tests that start programs, and is refused at once, in one line (a throw would
// print the source around it). Not part of the program.
import { setDefaultTimeout } from "bun:test";

/**
 * Milliseconds a test may take, the same for all: about twice what the slowest needs (43 s) on the slowest machine of
 * the CI. It ends a test that hangs, and measures none: the 5 s of `bun test` ended tests that start a program on a Mac
 * that was busy.
 */
const TEST_LIMIT = 90_000;

if (process.env.BUN_TEST_WORKER_ID === undefined) {
  console.error("menisk: run the tests with bun scripts/test.ts [file], not bun test");
  process.exit(1);
}
setDefaultTimeout(TEST_LIMIT);
