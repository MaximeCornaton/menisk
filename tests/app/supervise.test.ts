import { expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { startTimes } from "../../src/adapters/processes.ts";
import { supervise } from "../../src/app/supervise.ts";
import { bun } from "../children.ts";

setDefaultTimeout(30_000);

const SRC = join(import.meta.dir, "..", "..", "src");

test.each([
  ["too long", 0.001, false],
  ["stopped", 1, true],
])("a command that never ends does not keep its wrapper: %s", async (end, limit, stops) => {
  const script = `
    const { launch } = await import(${JSON.stringify(join(SRC, "adapters", "processes.ts"))});
    const { supervise } = await import(${JSON.stringify(join(SRC, "app", "supervise.ts"))});
    const child = launch(${JSON.stringify(bun("await Bun.sleep(20_000);"))}, process.env);
    // Nothing can be told to survive KILL: a command that cannot be stopped leaves it alive.
    const command = {
      exited: child.exited,
      measure: () => 0,
      forward() {},
      stop: async () => {},
      stopGroup: async () => {},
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
  // On macOS and Linux the command outlives a wrapper that could not stop it. On Windows it ends
  // with the wrapper: the system there closes what a process started when the process ends.
  const lives = startTimes([pid]).has(pid);
  expect(lives).toBe(process.platform !== "win32");
  if (lives) process.kill(pid, "SIGKILL");
});

test("a stop that cannot list the processes falls back to the group of the command, says so, and never crashes", async () => {
  const calls: string[] = [];
  const said: string[] = [];
  const command = {
    exited: new Promise<number | undefined>(() => {}),
    measure: () => 0,
    forward() {},
    stop: async () => {
      calls.push("stop");
      throw new NoAnswer("no list");
    },
    stopGroup: async () => void calls.push("group"),
    detach() {},
  };
  const result = await supervise(
    command,
    0.0005,
    new Promise(() => {}),
    { grace: 0, lastWait: 10 },
    (text) => said.push(text),
  );
  expect(result.end).toBe("too long");
  expect(calls).toEqual(["stop", "group"]);
  expect(said).toHaveLength(1);
  expect(said[0]).toContain("only its own group was stopped");
});

test.each([
  ["SIGTERM", []],
  ["SIGINT", ["SIGINT"]],
  ["SIGHUP", ["SIGHUP"]],
])("a stop asked by %s gives the command %j before the stop", async (asked, given) => {
  const calls: string[] = [];
  const command = {
    exited: new Promise<number | undefined>(() => {}),
    measure: () => 0,
    forward: (signal: string) => void calls.push(signal),
    stop: async () => void calls.push("stop"),
    stopGroup: async () => {},
    detach() {},
  };
  await supervise(command, 1, Promise.resolve(asked as NodeJS.Signals), { grace: 0, lastWait: 10 });
  expect(calls).toEqual([...given, "stop"]);
});
