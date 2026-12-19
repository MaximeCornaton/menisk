/**
 * The contract of a container on Windows, run by tests/adapters/containers-windows.test.ts in a process of its
 * own: it joins a Job Object, which a test runner must not. Prints one line, "ok", or throws.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { startTimes } from "../../src/adapters/processes.ts";
import { system } from "../../src/adapters/system.ts";
import { type Contained, NoContainer } from "../../src/domain/container.ts";
import { bun, parentOf, WAIT } from "../children.ts";

const { containers } = system;
const folder = mkdtempSync(join(tmpdir(), "menisk-job-"));
const alive = (pids: number[]) => pids.filter((pid) => startTimes(pids).has(pid));

async function until<T>(read: () => T | false | undefined): Promise<T> {
  for (const end = Date.now() + 20_000; Date.now() < end; await Bun.sleep(50)) {
    const value = read();
    if (value) return value;
  }
  throw new Error("it did not happen within 20 s");
}

// A bystander that is not started by the container: started before the wrapper joins, so outside of it.
const bystander = Bun.spawn(bun(WAIT), { stdout: "ignore" });

try {
  // An unknown command is a 127 that the wrapper can print, and no container is lost with it.
  await assert.rejects(containers.start(["x"], {}), NoContainer, "a start before enter has no job");

  containers.enter();
  containers.enter();

  const missing = await containers.start(["menisk-no-such-program"], process.env);
  missing.release();
  assert.equal(await missing.exited, 127);
  assert.ok(missing.said?.());

  // Kept from running until `release`, and never run once aborted: the place is held before the command exists.
  const mark = join(folder, "never");
  const held = await containers.start(
    bun(`require("node:fs").writeFileSync(${JSON.stringify(mark)}, "ran");`),
    process.env,
  );
  await Bun.sleep(500);
  assert.equal(existsSync(mark), false, "nothing runs before release");
  assert.deepEqual(containers.members(held.container, held.command), []);
  held.abort();
  held.release();
  await Bun.sleep(1000);
  assert.equal(existsSync(mark), false, "an aborted command never runs");

  const out = join(folder, "pids");
  const child = bun(
    `require("node:fs").appendFileSync(${JSON.stringify(out)}, process.pid + "\\n");` +
      parentOf(
        `require("node:fs").appendFileSync(${JSON.stringify(out)}, process.pid + "\\n");${WAIT}`,
      ),
  );
  const one: Contained = await containers.start(child, process.env);
  one.release();
  assert.equal(one.container.kind, "job");
  assert.equal(one.command.pid, process.pid, "the place is held by the wrapper");
  const pids = await until(() => {
    try {
      const found = readFileSync(out, "utf8").trim().split("\n").filter(Boolean).map(Number);
      return found.length >= 2 && found;
    } catch {
      return false;
    }
  });
  const members = containers.members(one.container, one.command);
  assert.deepEqual(
    [...members].sort(),
    [...pids].sort(),
    "the command and what it started, not the wrapper",
  );
  assert.ok(!members.includes(process.pid));
  assert.ok(containers.memory(one.container, one.command) > 0);

  await one.stop(2000);
  assert.deepEqual(alive(pids), [], "all members are stopped");
  assert.deepEqual(containers.members(one.container, one.command), []);
  assert.deepEqual(alive([bystander.pid]), [bystander.pid], "a bystander is never reached");

  // A job that cannot be opened is not told, never "none".
  const gone = { kind: "job" as const, name: "Local\\menisk-no-such-job" };
  assert.throws(() => containers.members(gone, one.command), NoAnswer);
  assert.throws(
    () => containers.members({ kind: "session", id: 1, born: "" }, one.command),
    NoAnswer,
  );

  console.log("ok");
} finally {
  bystander.kill();
  rmSync(folder, { recursive: true, force: true });
}
process.exit(0);
