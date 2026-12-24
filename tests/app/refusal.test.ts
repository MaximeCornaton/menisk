import { afterEach, beforeEach, describe, expect, type Mock, spyOn, test } from "bun:test";
import { clock } from "../../src/adapters/clock.ts";
import { thisProcess } from "../../src/adapters/processes.ts";
import { commandIdOf, QueueStore } from "../../src/adapters/queue-store.ts";
import type { Arrival } from "../../src/app/arrival.ts";
import { poll } from "../../src/app/poll.ts";
import { POLL } from "../../src/app/wait-for-turn.ts";
import type { Reading } from "../../src/domain/awake.ts";
import { HEAD_PATIENCE } from "../../src/domain/queue.ts";
import { FORGOTTEN_AFTER, RENEWED_EVERY } from "../../src/domain/refusal.ts";
import { MINUTE } from "../../src/domain/rule.ts";
import {
  arrivalOf,
  HEAVY,
  inAct,
  MACHINE,
  readingAt,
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

interface Asked {
  task: string;
  cost?: number;
  session?: number;
  priority?: boolean;
}

/** The queue over the real store, on a clock the test moves. Every waiting job polls once a step. */
class World {
  readonly store = new QueueStore(":memory:", simulatedProcess());
  /** Milliseconds the machine has run. */
  at = 0;
  /** Milliseconds the calendar was set forward, negative back. */
  set = 0;
  readonly #arrival: Arrival;
  readonly #ends = new Map<number, number>();

  /** `arrival` is what a poll asks with; a job that waits is named by its row, and arrives no more. */
  private constructor(arrival: Arrival) {
    this.#arrival = arrival;
  }

  now(): Reading {
    const reading = readingAt(this.at);
    return { ...reading, wall: reading.wall + this.set };
  }

  arrive({ task, cost = LIGHT, session = 1, priority = false }: Asked): number {
    const { wall, awake } = this.now();
    return inAct(this.store, () =>
      this.store.add({
        ...thisProcess(),
        session,
        class: "other",
        task: taskNamed(task),
        line: shownAs([task]),
        folder: "/",
        content: null,
        priority,
        defaultCost: cost,
        weight: cost,
        timeout: 1,
        queuedAt: wall,
        queuedAwake: awake,
      }),
    );
  }

  cancel(id: number): void {
    inAct(this.store, () => this.store.remove(id));
  }

  /** Asks for the turn of one job, as its `menisk run` does: true when it starts. */
  async poll(id: number): Promise<boolean> {
    const asking = {
      store: this.store,
      arrival: this.#arrival,
      id,
      key: null,
      read: () => MACHINE,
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
      this.cancel(id);
    }
    return this.askAll();
  }

  /** Every waiting job asks once: the ids that start. What runs goes on. */
  async askAll(): Promise<number[]> {
    const started: number[] = [];
    for (const { id } of inAct(this.store, () => this.store.waiting()))
      if (await this.poll(id)) started.push(id);
    return started;
  }

  /** The written refusal of a command line, if any. */
  refusal(task: string) {
    return this.refusals(task)[0];
  }

  /** The written refusals of a command line, one for each session and lane that asked for it. */
  refusals(task: string) {
    return inAct(this.store, () => this.store.refusals()).filter(
      (one) => one.commandId === commandIdOf(taskNamed(task).text),
    );
  }

  /** A large lane of which two jobs hold 4 GB, so that a heavy job is refused and a light one fits. */
  static async busy(): Promise<World> {
    const world = new World(await arrivalOf());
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
afterEach(() => {
  world.store.close();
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
  let id: number | undefined = heavy();
  await world.poll(id);
  for (let minute = 1; minute <= 60; minute++) {
    if (!queued(minute) && id !== undefined) {
      world.cancel(id);
      id = undefined;
    } else if (queued(minute) && id === undefined) {
      id = heavy();
    }
    world.arrive({ task: `light ${minute}`, session: 1000 + minute });
    also(minute);
    const started = await world.step();
    if (id !== undefined && started.includes(id)) return minute;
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
  ])("%s", async (_, life) => {
    expect(await startsAt(life)).toBeLessThanOrEqual(BOUND);
  });
});

test("a refusal ends by the start of what was refused, and its row goes in the same act", async () => {
  const id = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(id);
  expect(world.refusal("heavy")).toMatchObject({ weight: HEAVY });
  for (let minute = 0; minute < RUNS_FOR; minute++) await world.step();
  expect(inAct(world.store, () => world.store.running()).map((one) => one.id)).toEqual([id]);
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
  const id = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(id);
  const since = world.refusal("heavy")?.since;
  expect(since).toBeDefined();
  expect(await world.poll(world.arrive({ task: "heavy" }))).toBeTrue();
  expect(world.refusal("heavy")).toMatchObject({ since, weight: HEAVY });
  world.cancel(id);
  expect(await world.poll(world.arrive({ task: "heavy" }))).toBeTrue();
  expect(world.refusal("heavy")).toMatchObject({ since, weight: HEAVY });
});

test("a heavier job of the command line raises what was refused at once, a lighter one never lowers it", async () => {
  const id = world.arrive({ task: "heavy", cost: 7 });
  await world.poll(id);
  await world.poll(world.arrive({ task: "heavy", cost: HEAVY }));
  expect(world.refusal("heavy")).toMatchObject({
    weight: HEAVY,
    seen: world.refusal("heavy")?.since,
  });
  world.cancel(id);
  for (const { id } of inAct(world.store, () => world.store.waiting())) world.cancel(id);
  world.arrive({ task: "heavy", cost: 7 });
  world.at += RENEWED_EVERY;
  await world.askAll();
  expect(world.refusal("heavy")).toMatchObject({ weight: HEAVY });
});

test("a waiting head is written once a minute, whatever the polls", async () => {
  const writes = spyOn(world.store, "keepRefusal");
  const id = world.arrive({ task: "heavy", cost: HEAVY });
  // What holds the room does not end: the head waits.
  for (let elapsed = 0; elapsed <= 10 * MINUTE; elapsed += POLL) {
    world.at = elapsed;
    await world.poll(id);
  }
  expect(writes).toHaveBeenCalledTimes(1 + (10 * MINUTE) / RENEWED_EVERY);
});

test("a waiting head is renewed when the calendar was set back", async () => {
  const id = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(id);
  world.set = -2 * 60 * MINUTE;
  world.at += RENEWED_EVERY;
  await world.poll(id);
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
  const id = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(id);
  world.cancel(id);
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
  for (const { id } of inAct(world.store, () => world.store.waiting())) world.cancel(id);
  await world.poll(world.arrive({ task: "heavy", cost: SMALL, session: 1 }));
  expect(world.refusals("heavy").find(({ lane }) => lane === "small")).toMatchObject({
    since: { wall: world.now().wall },
  });
});

test("a command line that comes back ten minutes after it left keeps its patience, whenever it was last written", async () => {
  const id = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(id);
  const since = world.refusal("heavy")?.since;
  expect(since).toBeDefined();
  world.at += RENEWED_EVERY - 1;
  await world.poll(id);
  world.cancel(id);
  world.at += HEAD_PATIENCE;
  await world.poll(world.arrive({ task: "heavy", cost: HEAVY }));
  expect(world.refusal("heavy")).toMatchObject({ since });
});

test("a command line that no job has asked for is forgotten, one that comes back in time is not", async () => {
  const id = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(id);
  const since = world.refusal("heavy")?.since;
  expect(since).toBeDefined();
  world.cancel(id);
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
  const id = world.arrive({ task: "heavy", cost: HEAVY });
  await world.poll(id);
  // It starts and ends the job without a word about the refusal.
  inAct(world.store, () => world.store.start(id, HEAVY, world.now()));
  world.cancel(id);
  world.at += FORGOTTEN_AFTER;
  await world.poll(world.arrive({ task: "other", cost: HEAVY, session: 2 }));
  expect(world.refusal("heavy")).toBeUndefined();
});

test("the table does not grow with time", async () => {
  for (let minute = 0; minute < 60; minute++) {
    const id = world.arrive({ task: `heavy ${minute}`, cost: HEAVY });
    await world.step();
    world.cancel(id);
  }
  expect(inAct(world.store, () => world.store.refusals()).length).toBeLessThanOrEqual(
    FORGOTTEN_AFTER / MINUTE + 1,
  );
});
