import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { startTimes } from "../../src/adapters/processes.ts";
import { STILL_THERE, supervise } from "../../src/app/supervise.ts";
import { PassedThrough } from "../../src/domain/exits.ts";
import { parseJson } from "../../src/domain/json.ts";
import { memoryWatch, RUNAWAY_SHARE } from "../../src/domain/memory-watch.ts";
import { MINUTE } from "../../src/domain/rule.ts";
import { NO_RECORD } from "../../src/domain/stop-record.ts";
import { jsonAt, testClock } from "../support.ts";

const SRC = join(import.meta.dir, "..", "..", "src");

test.each([
  ["too long", 0.001, false],
  ["stopped", 1, true],
])("a command that never ends does not keep its wrapper: %s", async (end, limit, stops) => {
  const script = `
    const { launch } = await import(${JSON.stringify(join(SRC, "adapters", "processes.ts"))});
    const { supervise } = await import(${JSON.stringify(join(SRC, "app", "supervise.ts"))});
    const { NO_RECORD } = await import(${JSON.stringify(join(SRC, "domain", "stop-record.ts"))});
    const { running, pid } = launch(["/bin/sleep", "20"], process.env, process.cwd());
    // Nothing can be told to survive KILL: a command that cannot be stopped leaves it alive.
    const command = {
      exited: running.exited,
      measure: () => 0,
      forward() {},
      stop: async () => false,
      detach() {},
    };
    const stopped = ${stops} ? Promise.resolve("SIGTERM") : new Promise(() => {});
    const result = await supervise(command, { limit: ${limit}, stopped, patience: { grace: 0, lastWait: 100 }, record: NO_RECORD });
    console.log(JSON.stringify([pid, result.end]));`;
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
  expect(startTimes([pid]).has(pid)).toBe(true);
  process.kill(pid, "SIGKILL");
});

test("the stop is asked once, with the way to say what it could not do", async () => {
  const said: string[] = [];
  const command = {
    exited: new Promise<PassedThrough | undefined>(() => {}),
    measure: () => 0,
    forward() {},
    stop: async (_grace: number, say: (text: string) => void) => {
      say("partial");
      return false;
    },
    detach() {},
  };
  const result = await supervise(command, {
    limit: 0.0005,
    stopped: new Promise(() => {}),
    patience: { grace: 0, lastWait: 10 },
    record: NO_RECORD,
    say: (text) => said.push(text),
  });
  expect(result.end).toBe("too long");
  expect(said).toEqual(["partial"]);
});

test.each([
  ["is still there", true, [STILL_THERE]],
  ["has ended", false, []],
])("says whether something of the job is left after its stop: it %s", async (_, left, expected) => {
  const said: string[] = [];
  await supervise(
    { ...endless(), stop: async () => left },
    {
      limit: 0.0005,
      stopped: new Promise(() => {}),
      patience: { grace: 0, lastWait: 10 },
      record: NO_RECORD,
      say: (text) => said.push(text),
    },
  );
  expect(said).toEqual(expected);
});

test.each<[NodeJS.Signals, string[]]>([
  ["SIGTERM", []],
  ["SIGINT", ["SIGINT"]],
  ["SIGHUP", ["SIGHUP"]],
])("a stop asked by %s gives the command %j before the stop", async (asked, given) => {
  const calls: string[] = [];
  const command = {
    exited: new Promise<PassedThrough | undefined>(() => {}),
    measure: () => 0,
    forward: (signal: string) => void calls.push(signal),
    stop: async () => {
      calls.push("stop");
      return false;
    },
    detach() {},
  };
  await supervise(command, {
    limit: 1,
    stopped: Promise.resolve(asked),
    patience: { grace: 0, lastWait: 10 },
    record: NO_RECORD,
  });
  expect(calls).toEqual([...given, "stop"]);
});

/** A command that never ends and cannot be told anything: only the clock can end it. */
const endless = () => ({
  exited: new Promise<PassedThrough | undefined>(() => {}),
  measure: () => 0,
  forward() {},
  stop: async () => false,
  detach() {},
});

test("the time limit counts the time the machine runs: a sleep does not end the job, awake time does", async () => {
  const LIMIT = 0.001;
  const limitMs = LIMIT * MINUTE;
  const machine = testClock();
  const ended: string[] = [];
  const watching = supervise(endless(), {
    limit: LIMIT,
    stopped: new Promise(() => {}),
    patience: { grace: 0, lastWait: 0 },
    record: NO_RECORD,
    at: machine,
  }).then(({ end }) => ended.push(end));
  machine.sleep(60 * MINUTE);
  await Bun.sleep(3 * limitMs);
  expect(ended).toEqual([]);
  machine.run(limitMs);
  await watching;
  expect(ended).toEqual(["too long"]);
});

describe("a runaway", () => {
  const CEILING = 1;
  const SPAN = 100;
  const PATIENCE_OF_TEST = { grace: 7, lastWait: 10 };
  /** A command that uses `gb` and never ends, and what its stop was asked. */
  const using = (gb: number) => {
    const stops: Array<[number, unknown]> = [];
    const command = {
      ...endless(),
      measure: () => gb,
      stop: async (grace: number, say: unknown) => {
        stops.push([grace, typeof say]);
        return false;
      },
    };
    return { command, stops };
  };
  const watch = () =>
    memoryWatch({ ceiling: () => CEILING, pressure: () => "warning", sustained: SPAN });
  const never = new Promise<NodeJS.Signals>(() => {});

  test("ends like a time limit: the one stop, with the same patience, and the peak kept", async () => {
    const { command, stops } = using(5);
    const result = await supervise(command, {
      limit: 1,
      stopped: never,
      patience: PATIENCE_OF_TEST,
      record: NO_RECORD,
      watch: watch(),
    });
    expect(result).toMatchObject({ end: "runaway", threshold: CEILING * RUNAWAY_SHARE, peak: 5 });
    if (result.end !== "runaway") throw new Error("not a runaway");
    expect(result.span).toBeGreaterThanOrEqual(SPAN);
    expect(stops).toEqual([[PATIENCE_OF_TEST.grace, "function"]]);
  });

  test("is not one when the command ends before the span", async () => {
    const { command, stops } = using(5);
    const result = await supervise(
      { ...command, exited: Bun.sleep(10).then(() => PassedThrough.exited(0)) },
      { limit: 1, stopped: never, patience: PATIENCE_OF_TEST, record: NO_RECORD, watch: watch() },
    );
    expect(result).toMatchObject({ end: "exited", status: PassedThrough.exited(0), peak: 5 });
    expect(stops).toEqual([]);
  });

  test("a pressure that cannot be read ends nothing: the command's own end is returned", async () => {
    const { command, stops } = using(5);
    const result = await supervise(
      { ...command, exited: Bun.sleep(3 * SPAN).then(() => PassedThrough.exited(0)) },
      {
        limit: 1,
        stopped: never,
        patience: PATIENCE_OF_TEST,
        record: NO_RECORD,
        watch: memoryWatch({
          ceiling: () => CEILING,
          pressure: () => {
            throw new Error("the system broke");
          },
          sustained: SPAN,
        }),
      },
    );
    expect(result).toMatchObject({ end: "exited", status: PassedThrough.exited(0), peak: 5 });
    expect(stops).toEqual([]);
  });

  test("without a watch the memory ends nothing, and the peak is still kept", async () => {
    const { command } = using(5);
    const result = await supervise(command, {
      limit: 0.003,
      stopped: never,
      patience: PATIENCE_OF_TEST,
      record: NO_RECORD,
    });
    expect(result).toMatchObject({ end: "too long", peak: 5 });
  });

  test("the first of the limit and the runaway wins", async () => {
    const { command } = using(5);
    const result = await supervise(command, {
      limit: 0.0005,
      stopped: never,
      patience: PATIENCE_OF_TEST,
      record: NO_RECORD,
      watch: memoryWatch({ ceiling: () => CEILING, pressure: () => "warning", sustained: 60_000 }),
    });
    expect(result.end).toBe("too long");
  });

  test("a command under the share is left alone, whatever the pressure", async () => {
    const { command } = using(CEILING);
    const result = await supervise(command, {
      limit: 0.003,
      stopped: never,
      patience: PATIENCE_OF_TEST,
      record: NO_RECORD,
      watch: watch(),
    });
    expect(result.end).toBe("too long");
  });
});
