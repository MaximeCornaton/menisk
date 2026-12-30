import { afterEach, beforeEach, describe, expect, type Mock, spyOn, test } from "bun:test";
import { clock } from "../../src/adapters/clock.ts";
import { commandIdOf } from "../../src/adapters/queue/jobs.ts";
import { openQueue } from "../../src/adapters/queue/queue-store.ts";
import { poll } from "../../src/app/poll.ts";
import type { Reading } from "../../src/domain/awake.ts";
import type { ProcessIdentity } from "../../src/domain/processes.ts";
import { HEAD_PATIENCE, POLL } from "../../src/domain/queue.ts";
import { FORGOTTEN_AFTER, RENEWED_EVERY } from "../../src/domain/refusal.ts";
import { MINUTE } from "../../src/domain/units.ts";
import {
  arrivalOf,
  endRuns,
  HEAVY,
  inAct,
  MACHINE,
  newJob,
  readingAt,
  runOfItsOwn,
  SENSED,
  shownAs,
  simulatedProcess,
  taskNamed,
  testActs,
} from "../support.ts";

const LIGHT = 2;
/** Minutes a started job runs. */
const RUNS_FOR = 3;
const PATIENCE = HEAD_PATIENCE / MINUTE;
/** Minutes by which the heavy job has started: its patience, then what runs leaving, and the minutes it was away. */
const BOUND = PATIENCE + RUNS_FOR + 5;

/** A row of the queue: its id, and the `menisk run` it is of. */
type Added = ProcessIdentity & { id: number };

interface Asked {
  task: string;
  cost?: number;
  session?: number;
  priority?: boolean;
}

/** The queue over the real store, on a clock the test moves. Every waiting job polls once a step. */
class World {
  readonly store = openQueue(":memory:", simulatedProcess());
  /** Milliseconds the machine has run. */
  at = 0;
  /** Milliseconds the calendar was set forward, negative back. */
  set = 0;
  readonly #ends = new Map<number, number>();

  now(): Reading {
    const reading = readingAt(this.at);
    return { ...reading, wall: reading.wall + this.set };
  }

  /** A job that enters, with a `menisk run` of its own. */
  arrive({ task, cost = LIGHT, session = 1, priority = false }: Asked): Added {
    const { wall, awake } = this.now();
    const run = runOfItsOwn();
    const id = inAct(this.store, () =>
      this.store.jobs.add(
        newJob({
          ...run,
          session,
          task: taskNamed(task),
          line: shownAs([task]),
          priority,
          defaultCost: cost,
          queuedAt: wall,
          queuedAwake: awake,
        }),
      ),
    );
    return { ...run, id };
  }

  cancel({ id }: Pick<Added, "id">): void {
    inAct(this.store, () => this.store.jobs.remove(id));
  }

  /** Asks for the turn of one job, as its `menisk run` does: true when it starts. */
  async poll({ id, pid, born }: Added): Promise<boolean> {
    const asking = {
      store: this.store,
      arrival: await arrivalOf({ run: { pid, born } }),
      key: null,
      read: () => SENSED,
      describe: () => "",
    };
    const { outcome } = await testActs().run("runPoll", (act) => poll(act, asking));
    if (outcome !== "started") return false;
    this.#ends.set(id, this.at + RUNS_FOR * MINUTE);
    return true;
  }

  /** A minute: what is done ends, then every waiting job asks once: the ids that start. */
  step(): Promise<number[]> {
    this.at += MINUTE;
    for (const [id, end] of this.#ends) {
      if (end > this.at) continue;
      this.#ends.delete(id);
      this.cancel({ id });
    }
    return this.askAll();
  }

  /** Every waiting job asks once: the ids that start. What runs goes on. */
  async askAll(): Promise<number[]> {
    const started: number[] = [];
    for (const job of inAct(this.store, () => this.store.jobs.waiting()))
      if (await this.poll(job)) started.push(job.id);
    return started;
  }

  /** The written refusal of a command line, if any. */
  refusal(task: string) {
    return this.refusals(task)[0];
  }

  /** The written refusals of a command line, one for each session and lane that asked for it. */
  refusals(task: string) {
    return inAct(this.store, () => this.store.turns.refusals()).filter(
      (one) => one.commandId === commandIdOf(taskNamed(task).text),
    );
  }

  /** A large lane of which two jobs hold 4 GB, so that a heavy job is refused and a light one fits. */
  static async busy(): Promise<World> {
    const world = new World();
    for (const n of [1, 2])
      await await world.poll(world.arrive({ task: `running ${n}`, session: 100 + n }));
    return world;
  }
}

let world: World;
let time: Mock<typeof clock.now>;
beforeEach(async () => {
  time = spyOn(clock, "now");
  time.mockImplementation(() => world?.now() ?? readingAt(0));
  world = await World.busy();
});
afterEach(async () => {
  world.store.close();
  await endRuns();
  time.mockRestore();
});

interface Life {
  /** What the heavy job does at a minute: whether it is queued then. */
  queued?: (minute: number) => boolean;
  /** What else happens at a minute. */
  also?: (minute: number) => void;
}

/**
 * A stream of light jobs, each of its own session and command, one a minute, and the heavy job of session 1: the
 * minute it starts, or undefined if it has not after an hour.
 */
async function startsAt({
  queued = () => true,
  also = () => {},
}: Life): Promise<number | undefined> {
  const heavy = () => world.arrive({ task: "heavy", cost: HEAVY });
  let job: Added | undefined = heavy();
  await world.poll(job);
  for (let minute = 1; minute <= 60; minute++) {
    if (!queued(minute) && job !== undefined) {
      world.cancel(job);
      job = undefined;
    } else if (queued(minute) && job === undefined) {
      job = heavy();
    }
    world.arrive({ task: `light ${minute}`, session: 1000 + minute });
    also(minute);
    const started = await world.step();
    if (job !== undefined && started.includes(job.id)) return minute;
  }
  return undefined;
}

const awayOneMinuteIn = (every: number) => (minute: number) => minute % every !== 0;

describe("a heavy job behind a stream of light ones starts", () => {
  test.each<[string, Life]>([
    ["when it only waits", {}],
    ["when it is cancelled and queued again every nine minutes", { queued: awayOneMinuteIn(9) }],
    [
      "when lighter jobs of its command line start while it waits and while it is away",
      {
        queued: awayOneMinuteIn(9),
        also: (minute) => void (minute % 2 && world.arrive({ task: "heavy" })),
      },
    ],
    [
      "when priority jobs of its session start",
      {
        also: (minute) =>
          void (minute % 5 === 0 && world.arrive({ task: `now ${minute}`, priority: true })),
      },
    ],
    [
      "when its session has a sibling waiting while it is queued again",
      {
        queued: awayOneMinuteIn(9),
        also: (minute) => void (minute % 3 === 0 && world.arrive({ task: `sibling ${minute}` })),
      },
    ],
    [
      "when the calendar is set two hours back",
      {
        queued: awayOneMinuteIn(9),
        also: (minute) => {
          if (minute === 5) world.set = -2 * 60 * MINUTE;
        },
      },
    ],
    [
      "when the calendar is set a few seconds back at every minute",
      {
        queued: awayOneMinuteIn(9),
        also: () => {
          world.set -= 5_000;
        },
      },
    ],
    [
      "when the calendar is set a minute back",
      {
        queued: awayOneMinuteIn(9),
        also: (minute) => {
          if (minute === 5) world.set = -MINUTE;
        },
      },
    ],
    [
      "when the calendar is set two hours forward, then corrected",
      {
        queued: awayOneMinuteIn(9),
        also: (minute) => {
          if (minute === 3) world.set = 2 * 60 * MINUTE;
          if (minute === 6) world.set = 0;
        },
      },
    ],
  ])("%s", async (_, life) => {
    expect(await startsAt(life)).toBeLessThanOrEqual(BOUND);
  });
});

// The date of a session served before the calendar was set back is ahead of it, as an older menisk wrote it: left so,
// every session that came since would pass before it for as long as the calendar was set back.
test("a session served before the calendar was set two hours back is not behind every one since", async () => {
  inAct(world.store, () => world.store.turns.serve("large", 1, world.now().wall));
  const also = (minute: number) => {
    if (minute === 5) world.set = -2 * 60 * MINUTE;
  };
  expect(await startsAt({ queued: awayOneMinuteIn(9), also })).toBeLessThanOrEqual(BOUND);
});

test("a refusal ends by the start of what was refused, and its row goes in the same act", async () => {
  const job = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(job);
  expect(world.refusal("heavy")).toMatchObject({ weight: HEAVY });
  for (let minute = 0; minute < RUNS_FOR; minute++) await world.step();
  expect(inAct(world.store, () => world.store.jobs.running()).map((one) => one.id)).toEqual([
    job.id,
  ]);
  expect(world.refusal("heavy")).toBeUndefined();
});

test("a job of the session that is not of the command line ends nothing", async () => {
  await world.poll(world.arrive({ task: "heavy", cost: HEAVY }));
  expect(await world.poll(world.arrive({ task: "sibling", priority: true }))).toBeTrue();
  expect(world.refusal("heavy")).toBeDefined();
});

test("a head displaced for longer than the patience keeps since when it was refused", async () => {
  await world.poll(world.arrive({ task: "heavy", cost: HEAVY }));
  const since = world.refusal("heavy")?.since;
  expect(since).toBeDefined();
  world.arrive({ task: "urgent", cost: HEAVY, session: 2, priority: true });
  for (let minute = 0; minute <= PATIENCE; minute++) {
    world.at += MINUTE;
    await world.askAll();
  }
  expect(world.refusal("urgent")).toBeDefined();
  expect(world.refusal("heavy")).toMatchObject({ since, seen: { wall: world.now().wall } });
});

test("a lighter job of the command line ends nothing when it starts, the heavy one waiting or away", async () => {
  const job = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(job);
  const since = world.refusal("heavy")?.since;
  expect(since).toBeDefined();
  expect(await world.poll(world.arrive({ task: "heavy" }))).toBeTrue();
  expect(world.refusal("heavy")).toMatchObject({ since, weight: HEAVY });
  world.cancel(job);
  expect(await world.poll(world.arrive({ task: "heavy" }))).toBeTrue();
  expect(world.refusal("heavy")).toMatchObject({ since, weight: HEAVY });
});

test("a heavier job of the command line raises what was refused at once, a lighter one never lowers it", async () => {
  const job = world.arrive({ task: "heavy", cost: 7 });
  await world.poll(job);
  await world.poll(world.arrive({ task: "heavy", cost: HEAVY }));
  expect(world.refusal("heavy")).toMatchObject({
    weight: HEAVY,
    seen: world.refusal("heavy")?.since,
  });
  world.cancel(job);
  for (const row of inAct(world.store, () => world.store.jobs.waiting())) world.cancel(row);
  world.arrive({ task: "heavy", cost: 7 });
  world.at += RENEWED_EVERY;
  await world.askAll();
  expect(world.refusal("heavy")).toMatchObject({ weight: HEAVY });
});

test("a waiting head is written once a minute, whatever the polls", async () => {
  const writes = spyOn(world.store.turns, "keepRefusal");
  const job = world.arrive({ task: "heavy", cost: HEAVY });
  // What holds the room does not end: the head waits.
  for (let elapsed = 0; elapsed <= 10 * MINUTE; elapsed += POLL) {
    world.at = elapsed;
    await world.poll(job);
  }
  expect(writes).toHaveBeenCalledTimes(1 + (10 * MINUTE) / RENEWED_EVERY);
});

test("a waiting head is renewed when the calendar was set back", async () => {
  const job = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(job);
  world.set = -2 * 60 * MINUTE;
  world.at += RENEWED_EVERY;
  await world.poll(job);
  expect(world.refusal("heavy")).toMatchObject({ seen: { wall: world.now().wall } });
});

test("a job refused behind the head spends nothing before it is the first", async () => {
  const head = world.arrive({ task: "heavy", cost: HEAVY });
  const behind = world.arrive({ task: "behind", cost: HEAVY, session: 2 });
  await world.askAll();
  expect(world.refusal("heavy")).toBeDefined();
  expect(world.refusal("behind")).toBeUndefined();
  world.cancel(head);
  world.at += RENEWED_EVERY;
  await world.poll(behind);
  expect(world.refusal("behind")).toMatchObject({ since: { wall: world.now().wall } });
});

test("a session does not spend the patience of another one that asks for the same command line", async () => {
  const job = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(job);
  world.cancel(job);
  world.at += RENEWED_EVERY;
  await world.poll(world.arrive({ task: "heavy", cost: HEAVY, session: 2 }));
  expect(world.refusals("heavy")).toHaveLength(2);
  expect(world.refusals("heavy").find(({ session }) => session === 2)).toMatchObject({
    since: { wall: world.now().wall },
  });
});

test("a command line does not spend in one lane the patience it has in the other", async () => {
  const SMALL = MACHINE.capacity.small.each;
  while (await world.poll(world.arrive({ task: "small", cost: SMALL, session: 200 })));
  const inLarge = world.arrive({ task: "heavy", cost: HEAVY, session: 1 });
  await world.poll(inLarge);
  world.cancel(inLarge);
  world.at += RENEWED_EVERY;
  for (const row of inAct(world.store, () => world.store.jobs.waiting())) world.cancel(row);
  await world.poll(world.arrive({ task: "heavy", cost: SMALL, session: 1 }));
  expect(world.refusals("heavy").find(({ lane }) => lane === "small")).toMatchObject({
    since: { wall: world.now().wall },
  });
});

test("a command line that comes back ten minutes after it left keeps its patience, whenever it was last written", async () => {
  const job = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(job);
  const since = world.refusal("heavy")?.since;
  expect(since).toBeDefined();
  world.at += RENEWED_EVERY - 1;
  await world.poll(job);
  world.cancel(job);
  world.at += HEAD_PATIENCE;
  await world.poll(world.arrive({ task: "heavy", cost: HEAVY }));
  expect(world.refusal("heavy")).toMatchObject({ since });
});

test("a command line that no job has asked for is forgotten, one that comes back in time is not", async () => {
  const job = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(job);
  const since = world.refusal("heavy")?.since;
  expect(since).toBeDefined();
  world.cancel(job);
  world.at += FORGOTTEN_AFTER - 1;
  const back = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(back);
  expect(world.refusal("heavy")).toMatchObject({ since });
  world.cancel(back);
  world.at += FORGOTTEN_AFTER;
  await world.poll(world.arrive({ task: "heavy", cost: HEAVY }));
  expect(world.refusal("heavy")?.since.wall).toBe(world.now().wall);
});

test("the row an older menisk leaves when it starts the job is forgotten, and removed by a later write", async () => {
  const job = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(job);
  // It starts and ends the job without a word about the refusal.
  inAct(world.store, () => world.store.jobs.start(job.id, HEAVY, world.now()));
  world.cancel(job);
  world.at += FORGOTTEN_AFTER;
  await world.poll(world.arrive({ task: "other", cost: HEAVY, session: 2 }));
  expect(world.refusal("heavy")).toBeUndefined();
});

test("the table does not grow with time", async () => {
  for (let minute = 0; minute < 60; minute++) {
    const job = world.arrive({ task: `heavy ${minute}`, cost: HEAVY });
    await world.step();
    world.cancel(job);
  }
  expect(inAct(world.store, () => world.store.turns.refusals()).length).toBeLessThanOrEqual(
    FORGOTTEN_AFTER / MINUTE + 1,
  );
});
