import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startTimes } from "../../src/adapters/processes.ts";
import { onWindows } from "../../src/adapters/system.ts";

setDefaultTimeout(60_000);

/** The pid a wrapper left behind at its normal end, and whether it is alive a little after. */
async function survivor(order: "join-first" | "spawn-first"): Promise<boolean> {
  const folder = mkdtempSync(join(tmpdir(), "menisk-order-"));
  try {
    const out = join(folder, "pid");
    const wrapper = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        join(import.meta.dir, "windows-join-order.ts"),
        order,
        out,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    const [said, errors] = await Promise.all([
      new Response(wrapper.stdout).text(),
      new Response(wrapper.stderr).text(),
    ]);
    expect([said, errors, await wrapper.exited]).toEqual(["", "", 0]);
    const pid = Number(readFileSync(out, "utf8"));
    // The system closes a job when its last handle goes, a moment after the process ends.
    await Bun.sleep(1500);
    const lives = startTimes([pid]).has(pid);
    if (lives) process.kill(pid, "SIGKILL");
    return lives;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// Probe P-W3: Bun makes a job of its own at the first process it starts, and closes it with the process.
test.skipIf(!onWindows)(
  "what a command left behind lives when the wrapper joined its job first",
  async () => {
    expect(await survivor("join-first")).toBe(true);
  },
);

test.skipIf(!onWindows)(
  "mutation: a process started before the join takes the survivors with the wrapper",
  async () => {
    expect(await survivor("spawn-first")).toBe(false);
  },
);
