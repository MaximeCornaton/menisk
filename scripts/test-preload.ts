// Loaded by every `bun test` run from the root of the repository (`bunfig.toml`). It gives every test its one limit of
// time, and keeps its signals away from the run itself. Only a worker of `--parallel` loads it again for each file: any other run would be left with the 5 s of Bun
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

/**
 * What a signal reads as this whole group (0) or as every process of the person (-1), no test means: it is a pid that
 * was read before it was told, as the number of an empty text is 0.
 */
const NO_PROCESS_OF_A_TEST: readonly number[] = [0, -1];

const { kill } = process;
/** As `process.kill`, for a process that a test started. Set once for a worker: it cannot be written over. */
function killOne(pid: number, signal?: string | number): true {
  if (NO_PROCESS_OF_A_TEST.includes(pid))
    throw new Error(`a test signals ${pid}, which is no process: its pid was not told`);
  return kill.call(process, pid, signal);
}
if (Object.getOwnPropertyDescriptor(process, "kill")?.writable !== false)
  Object.defineProperty(process, "kill", { value: killOne, writable: false });
