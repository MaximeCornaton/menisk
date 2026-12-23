// Runs the whole suite as `SHARDS` processes at the same time: `bun scripts/test.ts`. Most of its time is spent waiting
// for programs it starts, so the shards share it without slowing each other. Not `bun test --parallel`: it runs each
// file in a fresh global object, where Bun 1.3.14 loses the value of a module that waits as it loads
// (`src/adapters/awake.ts`).
// Not part of the program.

/** More would gain little: the longest file alone takes about a quarter of the time of the whole suite (92 of 385 s). */
const SHARDS = 4;

/** Ends the shards with this program: a stopped run leaves nothing behind. */
const stopped = new AbortController();
for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(name, () => stopped.abort());
}

/** GitHub folds and marks lines by how they start, and these start with their shard. */
const { GITHUB_ACTIONS: _, ...env } = process.env;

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

async function passes(shard: number): Promise<boolean> {
  const tests = Bun.spawn(["bun", "test", `--shard=${shard}/${SHARDS}`, "tests"], {
    env,
    stdout: "pipe",
    stderr: "pipe",
    signal: stopped.signal,
  });
  await Promise.all([say(shard, tests.stdout), say(shard, tests.stderr)]);
  return (await tests.exited) === 0;
}

const shards = Array.from({ length: SHARDS }, (_, index) => index + 1);
const passed = await Promise.all(shards.map(passes));
const failed = shards.filter((_, index) => !passed[index]);
console.log(failed.length === 0 ? "every shard passed" : `failed: shard ${failed.join(", ")}`);
process.exitCode = failed.length === 0 ? 0 : 1;

export {};
