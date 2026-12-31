/**
 * A program that has the runtime finalize writers while `Bun.spawnSync` waits, then asks it for a child that ends by
 * itself. Up to Bun 1.4.2 what is finalized there is released on the loop that the call waits on: the next call never
 * looks at its child again, and returns at its limit of time only (oven-sh/bun#44581). In a test that limit is the
 * test's own, so one `spawnSync` in a long run of them stopped its test for good.
 *
 * It says, in one line of JSON, how many writers were collected by the end of the first call, and what the second one
 * returned.
 * Its standard error must be a pipe (a writer on it then holds a poll), and `BUN_JSC_slowPathAllocsBetweenGCs` set, so
 * that a collection runs inside the call.
 */
export {};

/** As many as the polls of a call that reads two pipes: its process, its output and its errors. */
const WRITERS = 3;
/** Milliseconds the second child lives, so that the call has to wait for it. */
const CHILD_LIVES_MS = 100;
/** Milliseconds after which the second call gives up: a call that sees its child end never comes near. */
const CALL_LIMIT_MS = 5000;
/** Bytes of output the first call takes: far more than the none that `true` writes. */
const OUTPUT_LIMIT_BYTES = 1024;

const kept: { writers: unknown[] } = { writers: [] };
const finalized: WeakRef<object>[] = [];
for (let made = 0; made < WRITERS; made += 1) {
  const writer = Bun.stderr.writer();
  writer.write("");
  writer.flush();
  kept.writers.push(writer);
  finalized.push(new WeakRef(writer));
}
// A WeakRef keeps its target until the job that made it ends.
await Bun.sleep(0);

Bun.spawnSync({
  cmd: ["true"],
  stdout: "pipe",
  stderr: "ignore",
  // The last option that the call reads: what is dropped here is collected once the call waits.
  get maxBuffer(): number {
    Bun.gc(true);
    kept.writers = [];
    return OUTPUT_LIMIT_BYTES;
  },
});
const collected = finalized.filter((ref) => ref.deref() === undefined).length;
const { stdout, exitedDueToTimeout } = Bun.spawnSync({
  cmd: ["sh", "-c", `sleep ${CHILD_LIVES_MS / 1000}; echo ended`],
  stdout: "pipe",
  stderr: "pipe",
  timeout: CALL_LIMIT_MS,
});
console.log(JSON.stringify({ collected, output: stdout.toString(), exitedDueToTimeout }));
