import { expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { startTimes } from "../../src/adapters/processes.ts";
import { supervise } from "../../src/app/supervise.ts";
import { parseJson } from "../../src/domain/json.ts";
import { MINUTE } from "../../src/domain/rule.ts";
import { bun } from "../children.ts";
import { onWindows } from "../platform.ts";
import { jsonAt, testClock } from "../support.ts";

setDefaultTimeout(30_000);

const SRC = join(import.meta.dir, "..", "..", "src");

test.each([
  ["too long", 0.001, false],
  ["stopped", 1, true],
])("a command that never ends does not keep its wrapper: %s", async (end, limit, stops) => {
  const script = `
    const { launch } = await import(${JSON.stringify(join(SRC, "adapters", "processes.ts"))});
    const { supervise } = await import(${JSON.stringify(join(SRC, "app", "supervise.ts"))});
    const child = await launch(${JSON.stringify(bun("await Bun.sleep(20_000);"))}, process.env);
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
  const reader = wrapper.stdout.getReader();
  const told = parseJson(new TextDecoder().decode((await reader.read()).value));
  const pid = jsonAt(told, 0);
  const ended = jsonAt(told, 1);
  if (typeof pid !== "number") throw new Error("the wrapper did not tell the pid");
  expect(ended).toBe(end);
  // On macOS and Linux the command outlives a wrapper that could not stop it. On Windows it ends with the
  // wrapper: the runtime puts what it starts in a job object that kills on close, and that holds for the
  // direct child only. What the command starts in turn is not reached (stage 2 of the Windows plan: job objects).
  const lives = startTimes([pid]).has(pid);
  expect(lives).toBe(!onWindows);
  if (lives) process.kill(pid, "SIGKILL");
});

test("the stop is asked once, with the way to say what it could not do", async () => {
  const said: string[] = [];
  const command = {
    exited: new Promise<number | undefined>(() => {}),
    measure: () => 0,
    forward() {},
    stop: async (_grace: number, say: (text: string) => void) => say("partial"),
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
  expect(said).toEqual(["partial"]);
});

test.each<[NodeJS.Signals, string[]]>([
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
    detach() {},
  };
  await supervise(command, 1, Promise.resolve(asked), { grace: 0, lastWait: 10 });
  expect(calls).toEqual([...given, "stop"]);
});

/** A command that never ends and cannot be told anything: only the clock can end it. */
const endless = () => ({
  exited: new Promise<number | undefined>(() => {}),
  measure: () => 0,
  forward() {},
  stop: async () => {},
  detach() {},
});

test("the time limit counts the time the machine runs: a sleep does not end the job, awake time does", async () => {
  const LIMIT = 0.001;
  const limitMs = LIMIT * MINUTE;
  const machine = testClock();
  const ended: string[] = [];
  const watching = supervise(
    endless(),
    LIMIT,
    new Promise(() => {}),
    { grace: 0, lastWait: 0 },
    () => {},
    machine,
  ).then(({ end }) => ended.push(end));
  machine.sleep(60 * MINUTE);
  await Bun.sleep(3 * limitMs);
  expect(ended).toEqual([]);
  machine.run(limitMs);
  await watching;
  expect(ended).toEqual(["too long"]);
});
