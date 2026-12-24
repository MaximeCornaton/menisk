import { describe, expect, test } from "bun:test";
import { Unusable } from "../../src/adapters/no-answer.ts";
import { thisProcess } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { type Entry, takeIn } from "../../src/app/take-in.ts";
import { enterQueue } from "../../src/app/wait-for-turn.ts";
import type { Attempt } from "../../src/domain/acts.ts";
import { inAct, readingAgo, shownAs, simulatedProcess, taskNamed, testActs } from "../support.ts";

/** Cannot be used for as many of its next acts as `lost` says. */
class Lost extends QueueStore {
  lost = 0;

  constructor() {
    super(":memory:", simulatedProcess());
  }

  override writeAct<T>(attempt: Attempt, work: () => T): T {
    if (this.lost > 0) {
      this.lost--;
      throw new Unusable("the queue cannot be used");
    }
    return super.writeAct(attempt, work);
  }
}

/** A store, the factory of what the job beside tells it of itself, and what was said. */
function scene() {
  const store = new Lost();
  const said: string[] = [];
  const queue = { store, acts: testActs(), say: (text: string) => said.push(text) };
  const entry = async (row?: number): Promise<Entry> => {
    const identity = {
      ...thisProcess(),
      session: 1,
      class: "other" as const,
      task: taskNamed("task"),
      line: shownAs(["true"]),
      folder: "/",
      priority: false,
      defaultCost: 7,
      timeout: 1,
    };
    const arrival = await enterQueue({
      identity,
      givenCost: null,
      ofWrapper: false,
      parent: undefined,
      fresh: false,
      readContent: async () => undefined,
    });
    return { arrival, row, content: { key: "k", name: "files k" } };
  };
  return { store, said, queue, entry };
}

/** A command that still runs, and one that has ended. */
const running = () => ({
  started: readingAgo(5000),
  pid: process.pid,
  over: new Promise<true>(() => {}),
});
const ended = () => ({ ...running(), over: Promise.resolve(true as const) });

const rows = (store: QueueStore) => inAct(store, () => store.jobs());

/** A job that already waits in the queue. */
async function waiting({ store, entry }: ReturnType<typeof scene>) {
  const { arrival } = await entry();
  const { queuedAt, queuedAwake } = arrival.job;
  return inAct(store, () =>
    store.add({ ...arrival.job, content: null, queuedAt, queuedAwake, weight: 3 }),
  );
}

describe("the queue takes in the command beside it", () => {
  test("its row is started with the true start and its weight, and no other is added", async () => {
    const found = scene();
    const row = await waiting(found);
    const command = running();
    const taken = await takeIn(found.queue, () => found.entry(row), command);
    expect(taken).toMatchObject({ id: row, cost: 3 });
    expect(rows(found.store).map(({ id }) => id)).toEqual([row]);
    expect(inAct(found.store, () => found.store.running())).toMatchObject([
      { id: row, startedAt: command.started.wall, cost: 3 },
    ]);
  });

  test("with no row, or one that is gone, one is added as running, with its content", async () => {
    for (const row of [undefined, 12]) {
      const found = scene();
      const taken = await takeIn(found.queue, () => found.entry(row), running());
      expect(inAct(found.store, () => found.store.running())).toMatchObject([
        { id: taken?.id, content: "k", cost: 7 },
      ]);
    }
  });

  test("an ask the queue does not answer is made again, and what the job is was told once", async () => {
    const found = scene();
    let asked = 0;
    found.store.lost = 2;
    const taken = await takeIn(
      found.queue,
      () => {
        asked++;
        return found.entry();
      },
      running(),
    );
    expect(taken).toBeDefined();
    expect(asked).toBe(1);
    expect(found.said).toEqual([]);
  });

  test("a command that ends before the queue answers is not taken in, nor asked about again", async () => {
    const found = scene();
    let asked = 0;
    // A second ask ends the loop by a failure that is said: an ask that never stops would hang, not fail.
    const entry = async (): Promise<Entry> => {
      if (asked++ > 0) throw new Error("asked again");
      throw new Unusable("the queue cannot be used");
    };
    expect(await takeIn(found.queue, entry, ended())).toBeUndefined();
    expect(found.said).toEqual([]);
    expect(rows(found.store)).toEqual([]);
  });

  test("a failure that will not get better is said once, and asked no more", async () => {
    const found = scene();
    const entry = async (): Promise<Entry> => {
      throw new Error("broken");
    };
    expect(await takeIn(found.queue, entry, running())).toBeUndefined();
    expect(found.said).toEqual(["the queue has not recorded this job: broken"]);
  });
});
