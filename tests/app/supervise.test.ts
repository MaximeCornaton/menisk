import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { startTimes } from "../../src/adapters/processes.ts";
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
      forward() {},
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
    { answer: 0, grace: 0, lastWait: 10 },
    (text) => said.push(text),
  );
  expect(result.end).toBe("too long");
  expect(calls).toEqual(["stop", "group"]);
  expect(said).toHaveLength(1);
  expect(said[0]).toContain("only its own group was stopped");
});

describe("a signal passed on", () => {
  /** What the command is given, in order, when it ends by itself after the signal or not at all. */
  async function given(endsByItself: boolean, answer: number) {
    const calls: string[] = [];
    const end = Promise.withResolvers<number | undefined>();
    const command = {
      exited: end.promise.then((code) => {
        calls.push("ended");
        return code;
      }),
      measure: () => 0,
      forward(signal: NodeJS.Signals) {
        calls.push(signal);
        if (endsByItself) setTimeout(() => end.resolve(0), 20);
      },
      stop: async () => {
        calls.push("stop");
        end.resolve(143);
      },
      stopGroup: async () => {},
      detach() {},
    };
    const asked = Promise.resolve<NodeJS.Signals>("SIGINT");
    const { end: ended } = await supervise(command, 1, asked, { answer, grace: 0, lastWait: 10 });
    expect(ended).toBe("stopped");
    return calls;
  }

  test("has a moment to be answered, and what the command left is stopped after it", async () => {
    // The wait ends with the command: a minute is never waited out.
    expect(await given(true, 60_000)).toEqual(["SIGINT", "ended", "stop"]);
  });

  test("is followed by the stop when it is not answered", async () => {
    expect(await given(false, 10)).toEqual(["SIGINT", "stop", "ended"]);
  });
});
