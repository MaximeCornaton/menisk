// The one door of the tests: the whole suite as `SHARDS` processes at the same time (`bun scripts/test.ts`), or the files
// that are named, in one (`bun scripts/test.ts ./tests/docs.test.ts`), with what else `bun test` takes (`-t name`). Most of its time is spent waiting
// for programs it starts, so the shards share it without slowing each other. Not `bun test --parallel`: it runs each
// file in a fresh global object, where Bun 1.3.14 loses the value of a module that waits as it loads
// (`src/adapters/awake.ts`).
// Not part of the program.
import { NO_CACHE_IN_HOME } from "./test-env.ts";
import { DOOR_MARK } from "./test-mark.ts";

/**
 * The number of processes. The longest file, about a seventh of the time of all the tests (95 of 632 s on the Ubuntu
 * of the CI), bounds what more could gain.
 */
const SHARDS = 4;
/**
 * Milliseconds a test may take, the same for all: about twice what the slowest needs (43 s) on the slowest machine of
 * the CI. It ends a test that hangs, and measures none: the 5 s of `bun test` ended tests that start a program on a Mac
 * that was busy.
 */
const TEST_LIMIT = 90_000;

/** Ends the shards with this program: a stopped run leaves nothing behind. */
const stopped = new AbortController();
for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(name, () => stopped.abort());
}

/** GitHub folds and marks lines by how they start, and these start with their shard. */
const { GITHUB_ACTIONS: _, ...inherited } = process.env;
/** What a run of `bun test` sees: the mark lets it past the guard (`scripts/test-guard.ts`). */
const env = { ...inherited, ...NO_CACHE_IN_HOME, [DOOR_MARK]: String(process.pid) };

/** Says each line as it comes, after its shard: a run cut short has said all it saw, and two shards never mix a line. */
async function say(shard: number, output: ReadableStream<Uint8Array>): Promise<void> {
  const decoder = new TextDecoder();
  let unfinished = "";
  for await (const chunk of output) {
    const lines = (unfinished + decoder.decode(chunk, { stream: true })).split("\n");
    unfinished = lines.pop() ?? "";
    for (const line of lines) console.log(`${shard}| ${line}`);
  }
  if (unfinished) console.log(`${shard}| ${unfinished}`);
}

async function passes(shard: number, asked: readonly string[]): Promise<boolean> {
  // This very Bun: one found by its name can be a launcher, and the guard would then not have the door as its parent.
  const tests = Bun.spawn([process.execPath, "test", `--timeout=${TEST_LIMIT}`, ...asked], {
    env,
    stdout: "pipe",
    stderr: "pipe",
    signal: stopped.signal,
  });
  await Promise.all([say(shard, tests.stdout), say(shard, tests.stderr)]);
  return (await tests.exited) === 0;
}

const named = process.argv.slice(2);
const shards = Array.from({ length: named.length > 0 ? 1 : SHARDS }, (_, index) => index + 1);
const passed = await Promise.all(
  shards.map((shard) =>
    passes(shard, named.length > 0 ? named : [`--shard=${shard}/${SHARDS}`, "tests"]),
  ),
);
const failed = shards.filter((_, index) => !passed[index]);
console.log(failed.length === 0 ? "every shard passed" : `failed: shard ${failed.join(", ")}`);
process.exitCode = failed.length === 0 ? 0 : 1;
