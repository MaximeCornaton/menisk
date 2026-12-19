import { expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { onWindows } from "../../src/adapters/system.ts";

setDefaultTimeout(60_000);

// The container of a Windows job, with real processes: in a process of its own, which joins the job.
// On macOS and Linux the containers are sessions, and have tests/adapters/containers.test.ts.
test.skipIf(!onWindows)(
  "a job holds a command and what it starts, stops them and nothing else, and says what it cannot read",
  async () => {
    const child = Bun.spawn(
      [process.execPath, "--no-env-file", join(import.meta.dir, "windows-job-contract.ts")],
      { stdout: "pipe", stderr: "pipe" },
    );
    const [out, err] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect([out.trim(), err, await child.exited]).toEqual(["ok", "", 0]);
  },
);
