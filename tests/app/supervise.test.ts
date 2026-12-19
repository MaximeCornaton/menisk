import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { launch, runningTree, startTimes } from "../../src/adapters/processes.ts";
import { supervise } from "../../src/app/supervise.ts";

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
      stop: async () => {},
      stopGroup: async () => {},
      detach() {},
    };
    const stopped = ${stops} ? Promise.resolve("SIGTERM") : new Promise(() => {});
    const result = await supervise(command, ${limit}, stopped, { answer: 0, grace: 0, lastWait: 100 });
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

test("a stop that cannot list the processes falls back to the group of the command, says so, and never crashes", async () => {
  const calls: string[] = [];
  const said: string[] = [];
  const command = {
    exited: new Promise<number | undefined>(() => {}),
    measure: () => 0,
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
    { answer: 0, grace: 0, lastWait: 10 },
    (text) => said.push(text),
  );
  expect(result.end).toBe("too long");
  expect(calls).toEqual(["stop", "group"]);
  expect(said).toHaveLength(1);
  expect(said[0]).toContain("only its own group was stopped");
});

describe("a stop asked for", () => {
  /** What the command is asked, once, whatever the signal: the ladder is the port's. */
  async function asked(signal: NodeJS.Signals | undefined) {
    const calls: unknown[] = [];
    const command = {
      exited: new Promise<number | undefined>(() => {}),
      measure: () => 0,
      stop: async (...args: unknown[]) => void calls.push(args),
      stopGroup: async () => {},
      detach() {},
    };
    const stopped = signal ? Promise.resolve(signal) : new Promise<NodeJS.Signals>(() => {});
    await supervise(command, signal ? 1 : 0.0005, stopped, { answer: 7, grace: 8, lastWait: 10 });
    return calls;
  }

  test.each(["SIGINT", "SIGHUP", "SIGTERM"] as const)(
    "%s is given to the one stop",
    async (signal) => {
      expect(await asked(signal)).toEqual([[{ answer: 7, grace: 8 }, signal]]);
    },
  );

  test("the time limit asks for no signal", async () => {
    expect(await asked(undefined)).toEqual([[{ answer: 7, grace: 8 }, undefined]]);
  });

  // Real processes and an answer of ten minutes that nothing may wait for: no clock decides these.
  const LONG = { answer: 600_000, grace: 5_000, lastWait: 1_000 };
  test.each([
    ["a TERM asked for", 1, Promise.resolve<NodeJS.Signals>("SIGTERM"), "stopped"],
    ["the time limit", 0.0005, new Promise<NodeJS.Signals>(() => {}), "too long"],
  ] as const)("%s waits for no answer", async (_, limit, stopped, end) => {
    const child = launch(["/bin/sh", "-c", "exec sleep 120"], process.env);
    const result = await supervise(runningTree(child), limit, stopped, LONG);
    expect(result.end).toBe(end);
    expect(startTimes([child.pid]).has(child.pid)).toBe(false);
  });
});
