import { expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { startTimes } from "../../src/adapters/processes.ts";

setDefaultTimeout(30_000);

const SRC = join(import.meta.dir, "..", "..", "src");

test.each([
  ["too long", 0.001, false],
  ["stopped", 1, true],
])("a command that never ends does not keep its wrapper: %s", async (end, limit, stops) => {
  const script = `
    const { launch } = await import(${JSON.stringify(join(SRC, "adapters", "processes.ts"))});
    const { supervise } = await import(${JSON.stringify(join(SRC, "app", "supervise.ts"))});
    const child = launch(["/bin/sleep", "20"], process.env);
    // Nothing can be told to survive KILL: a command that cannot be stopped leaves it alive.
    const command = {
      exited: child.exited,
      measure: () => 0,
      forward() {},
      stop: async () => {},
      detach() {},
    };
    const stopped = ${stops} ? Promise.resolve("SIGTERM") : new Promise(() => {});
    const result = await supervise(command, ${limit}, stopped, { grace: 0, lastWait: 100 });
    console.log(JSON.stringify([child.pid, result.end]));`;
  const wrapper = Bun.spawn([process.execPath, "-e", script], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });
  expect(await wrapper.exited).toBe(0);
  const told = wrapper.stdout.getReader();
  const [pid, ended] = JSON.parse(new TextDecoder().decode((await told.read()).value));
  expect(ended).toBe(end);
  expect(startTimes([pid]).has(pid)).toBe(true);
  process.kill(pid, "SIGKILL");
});
