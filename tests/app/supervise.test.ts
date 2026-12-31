import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { startTimes } from "../../src/adapters/processes.ts";
import { supervise } from "../../src/app/supervise.ts";
import { PassedThrough } from "../../src/domain/exits.ts";
import { parseJson } from "../../src/domain/json.ts";
import {
  LONGEST_PAUSE,
  memoryWatch,
  RUNAWAY_SHARE,
  SHORTEST_PAUSE,
} from "../../src/domain/memory-watch.ts";
import { NO_RECORD, type StopState } from "../../src/domain/stop-record.ts";
import { MINUTE, SECOND } from "../../src/domain/units.ts";
import { jsonAt, ORIGIN, testClock, unguarded } from "../support.ts";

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
      processorTime: () => undefined,
      measure: () => ({ gb: 0, complete: true }),
      forward() {},
      stop: async () => undefined,
      detach() {},
    };
    const { memoryWatch } = await import(${JSON.stringify(join(SRC, "domain", "memory-watch.ts"))});
    const stopped = ${stops} ? Promise.resolve("SIGTERM") : new Promise(() => {});
    const result = await supervise(command, { watch: memoryWatch({ ceiling: () => undefined, pressure: () => undefined }), limit: ${limit}, stopped, grace: 0, record: NO_RECORD });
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
    processorTime: () => undefined,
    measure: () => ({ gb: 0, complete: true }),
    forward() {},
    stop: async (_grace: number, say: (text: string) => void) => {
      say("partial");
      return undefined;
    },
    detach() {},
  };
  const result = await supervise(command, {
    watch: unguarded(),
    limit: 0.0005,
    stopped: new Promise(() => {}),
    grace: 0,
    record: NO_RECORD,
    say: (text) => said.push(text),
  });
  expect(result.end).toBe("too long");
  expect(said).toEqual(["partial"]);
});

const STOP_LEFT: StopState = { asked: ORIGIN, killDue: ORIGIN, found: [] };

test.each([
  ["is still there", STOP_LEFT],
  ["has ended", undefined],
])("tells what its stop left of the job: it %s", async (_, left) => {
  const result = await supervise(
    { ...endless(), stop: async () => left },
    {
      limit: 0.0005,
      stopped: new Promise(() => {}),
      grace: 0,
      record: NO_RECORD,
      watch: unguarded(),
    },
  );
  expect(result.left).toEqual(left);
});

test.each<[NodeJS.Signals, string[]]>([
  ["SIGTERM", []],
  ["SIGINT", ["SIGINT"]],
  ["SIGHUP", ["SIGHUP"]],
])("a stop asked by %s gives the command %j before the stop", async (asked, given) => {
  const calls: string[] = [];
  const command = {
    exited: new Promise<PassedThrough | undefined>(() => {}),
    processorTime: () => undefined,
    measure: () => ({ gb: 0, complete: true }),
    forward: (signal: string) => void calls.push(signal),
    stop: async () => {
      calls.push("stop");
      return undefined;
    },
    detach() {},
  };
  await supervise(command, {
    watch: unguarded(),
    limit: 1,
    stopped: Promise.resolve(asked),
    grace: 0,
    record: NO_RECORD,
  });
  expect(calls).toEqual([...given, "stop"]);
});

const USED = 1234;

test.each([
  ["was not stopped by Menisk", Promise.resolve(PassedThrough.exited(1)), USED],
  ["was stopped", new Promise<PassedThrough | undefined>(() => {}), undefined],
])("tells the processor time of a command only when it %s", async (_, exited, told) => {
  const result = await supervise(
    { ...endless(), exited, processorTime: () => USED },
    {
      limit: 0.0005,
      stopped: new Promise(() => {}),
      grace: 0,
      record: NO_RECORD,
      watch: unguarded(),
    },
  );
  expect(result.processor).toBe(told);
});

/** A command that never ends and cannot be told anything: only the clock can end it. */
const endless = () => ({
  exited: new Promise<PassedThrough | undefined>(() => {}),
  processorTime: () => undefined,
  measure: () => ({ gb: 0, complete: true }),
  forward() {},
  stop: async () => undefined,
  detach() {},
});

/** How many times the memory is looked at in the time of a few of the shortest pauses, each look taking `took` ms. */
async function looksOf(took: number): Promise<number> {
  const machine = testClock();
  const stop = Promise.withResolvers<NodeJS.Signals>();
  let looks = 0;
  const command = {
    ...endless(),
    measure: () => {
      looks += 1;
      machine.run(took);
      return { gb: 1, complete: true };
    },
  };
  const watching = supervise(command, {
    watch: unguarded(),
    limit: 1,
    stopped: stop.promise,
    grace: 0,
    record: NO_RECORD,
    at: machine,
  });
  await Bun.sleep(4 * SHORTEST_PAUSE);
  stop.resolve("SIGTERM");
  await watching;
  return looks;
}

test("a memory that costs much to look at is looked at less often, once its command has run for a while", async () => {
  const [cheap, young, old] = await Promise.all([
    looksOf(0),
    looksOf(SECOND),
    looksOf(10 * LONGEST_PAUSE),
  ]);
  expect(cheap).toBeGreaterThan(1);
  expect(young).toBeGreaterThan(1);
  expect(old).toBe(1);
});

test("a command of which a measure was not read is not said complete", async () => {
  const command = {
    ...endless(),
    exited: Promise.resolve(PassedThrough.exited(0)),
    measure: () => {
      throw new NoAnswer("the system does not list the processes");
    },
  };
  const result = await supervise(command, {
    watch: unguarded(),
    limit: 1,
    stopped: new Promise(() => {}),
    record: NO_RECORD,
  });
  expect(result).toMatchObject({ end: "exited", peak: 0, complete: false });
});

test("gives the instant its memory was at its peak, as the clock it was given reads it", async () => {
  const machine = testClock();
  const command = {
    ...endless(),
    exited: Promise.resolve(PassedThrough.exited(0)),
    measure: () => ({ gb: 1, complete: true }),
  };
  machine.run(MINUTE);
  const result = await supervise(command, {
    watch: unguarded(),
    limit: 1,
    stopped: new Promise(() => {}),
    record: NO_RECORD,
    at: machine,
  });
  expect(result.peakedAt).toMatchObject({ awake: ORIGIN.awake + MINUTE });
});

test("the time limit counts the time the machine runs: a sleep does not end the job, awake time does", async () => {
  const LIMIT = 0.001;
  const limitMs = LIMIT * MINUTE;
  const machine = testClock();
  const ended: string[] = [];
  const watching = supervise(endless(), {
    watch: unguarded(),
    limit: LIMIT,
    stopped: new Promise(() => {}),
    grace: 0,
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
  const GRACE = 7;
  /** A command that uses `gb` and never ends, and what its stop was asked. */
  const using = (gb: number, complete = true) => {
    const stops: Array<[number, unknown]> = [];
    const command = {
      ...endless(),
      measure: () => ({ gb, complete }),
      stop: async (grace: number, say: unknown) => {
        stops.push([grace, typeof say]);
        return undefined;
      },
    };
    return { command, stops };
  };
  const watch = () =>
    memoryWatch({ ceiling: () => CEILING, pressure: () => "warning", sustained: SPAN });
  const never = new Promise<NodeJS.Signals>(() => {});

  test("ends like a time limit: the one stop, with the same grace, and the peak kept", async () => {
    const { command, stops } = using(5);
    const result = await supervise(command, {
      limit: 1,
      stopped: never,
      grace: GRACE,
      record: NO_RECORD,
      watch: watch(),
    });
    expect(result).toMatchObject({ end: "runaway", threshold: CEILING * RUNAWAY_SHARE, peak: 5 });
    if (result.end !== "runaway") throw new Error("not a runaway");
    expect(result.span).toBeGreaterThanOrEqual(SPAN);
    expect(stops).toEqual([[GRACE, "function"]]);
  });

  test("is one by what is seen, though the system does not tell of all it holds", async () => {
    const { command } = using(5, false);
    const result = await supervise(command, {
      limit: 1,
      stopped: never,
      grace: GRACE,
      record: NO_RECORD,
      watch: watch(),
    });
    expect(result).toMatchObject({ end: "runaway", peak: 5, complete: false });
  });

  test("is not one when the command ends before the span", async () => {
    const { command, stops } = using(5);
    const result = await supervise(
      { ...command, exited: Bun.sleep(10).then(() => PassedThrough.exited(0)) },
      { limit: 1, stopped: never, grace: GRACE, record: NO_RECORD, watch: watch() },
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
        grace: GRACE,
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

  test("with no ceiling the memory ends nothing, and the peak is still kept", async () => {
    const { command } = using(5);
    const result = await supervise(command, {
      watch: unguarded(),
      limit: 0.003,
      stopped: never,
      grace: GRACE,
      record: NO_RECORD,
    });
    expect(result).toMatchObject({ end: "too long", peak: 5 });
  });

  test("the first of the limit and the runaway wins", async () => {
    const { command } = using(5);
    const result = await supervise(command, {
      limit: 0.0005,
      stopped: never,
      grace: GRACE,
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
      grace: GRACE,
      record: NO_RECORD,
      watch: watch(),
    });
    expect(result.end).toBe("too long");
  });
});
