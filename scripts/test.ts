// Runs the whole suite as `SHARDS` processes at the same time: `bun scripts/test.ts`. Most of its time is spent waiting
// for programs it starts, so the shards share it without slowing each other. Not `bun test --parallel`: it runs each
// file in a fresh global object, where Bun 1.3.14 loses the value of a module that waits as it loads
// (`src/adapters/awake.ts`).
// Not part of the program.

/** More would gain little: the longest file alone takes a fifth of the time of the whole suite. */
const SHARDS = 4;

/** Runs one shard and says what it wrote once it has ended, so that two shards never mix their lines. */
async function passed(shard: number): Promise<boolean> {
  const tests = Bun.spawn(["bun", "test", `--shard=${shard}/${SHARDS}`, "tests"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, errors, code] = await Promise.all([
    new Response(tests.stdout).text(),
    new Response(tests.stderr).text(),
    tests.exited,
  ]);
  process.stdout.write(`== shard ${shard} of ${SHARDS}\n${out}${errors}`);
  return code === 0;
}

const shards = Array.from({ length: SHARDS }, (_, index) => passed(index + 1));
const results = await Promise.all(shards);
process.exitCode = results.every(Boolean) ? 0 : 1;

export {};
