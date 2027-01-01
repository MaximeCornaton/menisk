import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import type { Content } from "../../src/adapters/git.ts";
import { NoAnswer, RefusedFact, Unusable } from "../../src/adapters/no-answer.ts";
import { commandIdOf } from "../../src/adapters/queue/jobs.ts";
import { openQueue } from "../../src/adapters/queue/queue-store.ts";
import * as timing from "../../src/adapters/within.ts";
import { type Arrival, enterQueue, type Identity } from "../../src/app/arrival.ts";
import type { ContentReader } from "../../src/app/content-reader.ts";
import { queueState } from "../../src/app/queue-state.ts";
import { viewOf } from "../../src/app/queue-status.ts";
import { groupBySession } from "../../src/app/session-view.ts";
import { CHANGED, waitForTurn } from "../../src/app/wait-for-turn.ts";
import type { Attempt } from "../../src/domain/acts.ts";
import type { Reading } from "../../src/domain/awake.ts";
import type { Place } from "../../src/domain/decide.ts";
import { markOf } from "../../src/domain/job-mark.ts";
import { parseJson } from "../../src/domain/json.ts";
import type { PlaceBeside } from "../../src/domain/place-beside.ts";
import {
  HEAD_PATIENCE,
  JOB_VARIABLE,
  type Machine,
  POLL,
  POLL_PER_PLACE,
  type Pressure,
  TURN_KEPT,
} from "../../src/domain/queue.ts";
import type { StoredQueue } from "../../src/domain/stored-queue.ts";
import { HOUR, MINUTE, SECOND } from "../../src/domain/units.ts";
import {
  awakeOf,
  boundedStop,
  countingStore,
  EVER,
  endRuns,
  identity,
  inAct,
  newJob as job,
  MACHINE,
  NO_PLACE_BESIDE,
  readingAgo,
  readingAt,
  refusedSince,
  SENSED,
  simulatedProcess,
  spanOf,
  storedJobs,
  type TestClock,
  taskNamed,
  testActs,
  testClock,
} from "../support.ts";
import { until } from "../until.ts";

/** Fails the first time it is asked, as a busy database does. */
function failsOnce(problem: Error): StoredQueue {
  const store = openQueue(":memory:", simulatedProcess());
  let pending: Error | undefined = problem;
  return {
    ...store,
    writeAct<T>(attempt: Attempt, work: () => T): T {
      const met = pending;
      pending = undefined;
      if (met) throw met;
      return store.writeAct(attempt, work);
    },
  };
}

/** Fails its next act with `problem` once `lose` is called, a look or a write: put right by the one after. */
type LostOnce = StoredQueue & { lose(): void };

function lostOnce(
  problem: Error = new Unusable("the queue cannot be used (SQLITE_NOTADB)"),
): LostOnce {
  const store = openQueue(":memory:", simulatedProcess());
  let lost = false;
  const meet = () => {
    if (!lost) return;
    lost = false;
    throw problem;
  };
  return {
    ...store,
    lose() {
      lost = true;
    },
    readAct<T>(attempt: Attempt, work: () => T): T {
      meet();
      return store.readAct(attempt, work);
    },
    writeAct<T>(attempt: Attempt, work: () => T): T {
      meet();
      return store.writeAct(attempt, work);
    },
  };
}

afterEach(endRuns);

const content = (key: string): Content => ({ key, name: `files ${key}` });

/** More reads than any turn needs: a job that reads again and again is a loop, and fails at once. */
const MOST_READS = 10;

/** A reader of what `answer` says, that counts what it was asked and fails at a loop. */
function counting(answer: (calls: number) => Content | undefined) {
  let calls = 0;
  const read: ContentReader = async () => {
    if (calls >= MOST_READS) throw new Error("the files are read again and again");
    return answer(calls++);
  };
  return Object.assign(read, { calls: () => calls });
}

/** Answers one after the other, the last for ever. */
const reads = (...answers: (Content | undefined)[]) =>
  counting((call) => answers[Math.min(call, answers.length - 1)]);

/** A job of files nobody can tell: nothing is shared with it. Made by the factory, as run-job makes it. */
function arrival(
  given: Partial<Identity> = {},
  readContent: ContentReader = reads(undefined),
  fresh = false,
  now?: () => Reading,
  givenCost: number | null = null,
): Promise<Arrival> {
  const arriving = { identity: identity(given), givenCost, ofWrapper: false, parent: markOf({}) };
  return enterQueue({ ...arriving, fresh, readContent }, now);
}

/** What the place of a job is said as: the words are the renderer's, the facts are the queue's. */
const words = (place: Place) => JSON.stringify(place);

const acts = testActs();

type Waiting = Parameters<typeof waitForTurn>[1];

/** What a turn waits with: on this queue, with nothing said and no place beside it, unless a test says. */
const waitingOn = (store: StoredQueue, given: Partial<Waiting> = {}): Waiting => ({
  store,
  stopped: new Promise(() => {}),
  say: () => {},
  describe: words,
  describeOverruled: (asked, booked) => `${asked} overruled by ${booked}`,
  placeBeside: NO_PLACE_BESIDE,
  acts,
  ...given,
});

async function wait(
  store: StoredQueue,
  said: string[],
  stopped = new Promise<NodeJS.Signals>(() => {}),
) {
  const waiting = waitingOn(store, { stopped, say: (text) => said.push(text) });
  return waitForTurn(await arrival(), waiting);
}

/** A queue that can be lost, with a job that fills its memory, and another that waits behind it. */
async function waitingBehind(take: "taken" | "held") {
  const store = lostOnce();
  const { stopped, stop } = boundedStop();
  const holder = inAct(store, () => {
    const id = store.jobs.add(job({ defaultCost: 1000 }));
    store.jobs.start(id, 1000, readingAgo(0));
    return id;
  });
  const said: string[] = [];
  const arrived = await arrival({ defaultCost: 1000 });
  const turn = waitForTurn(
    arrived,
    waitingOn(store, {
      stopped,
      say: (text) => said.push(text),
      placeBeside: { take: () => take },
    }),
  );
  const rows = () => inAct(store, () => storedJobs(store).map(({ id }) => id));
  await until(() => said.length === 1);
  return { store, holder, said, rows, turn, stop, arrived };
}

test("a job that waits keeps its row through a queue lost for one poll", async () => {
  const { store, holder, said, rows, turn, stop } = await waitingBehind("held");
  const before = rows();
  store.lose();
  // The line of the wait beside, then the line of the queue again, once it is put right.
  await until(() => said.length === 3);
  expect(said[1]).toContain("so it waits for the command beside the queue");
  expect(said[2]).toContain('"place":1');
  expect(before).toContain(holder);
  expect(rows()).toEqual(before);
  stop();
  expect((await turn).outcome).toBe("stopped");
});

test("a fact that the system refuses is asked once: the job goes beside the queue", async () => {
  const refused = new RefusedFact("the system refuses to tell its memory pressure");
  let asked = 0;
  const said: string[] = [];
  const waiting = waitingOn(openQueue(":memory:", simulatedProcess()), {
    stopped: boundedStop().stopped,
    say: (text) => said.push(text),
    placeBeside: { take: () => "taken" },
  });
  const turn = await waitForTurn(await arrival(), waiting, () => {
    asked++;
    throw refused;
  });
  expect(turn).toMatchObject({ outcome: "beside", reason: refused.message });
  expect([asked, said]).toEqual([1, []]);
});

test("a job that goes beside the queue after waiting in it says the run whose row has to go", async () => {
  const { store, turn, arrived } = await waitingBehind("taken");
  store.lose();
  const { pid, born } = arrived.job;
  expect(await turn).toMatchObject({ outcome: "beside", queuedAs: { pid, born } });
});

test("a queue file moved aside, a new one, then the first one back: the job goes on in its row there, and starts", async () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const path = join(folder, "queue.db");
  const aside = `${path}.aside`;
  /** A queue made at `path`, where a job fills its memory. */
  const filled = () => {
    const other = openQueue(path, simulatedProcess());
    const holder = inAct(other, () => {
      const id = other.jobs.add(job({ defaultCost: 1000 }));
      other.jobs.start(id, 1000, clock.now());
      return id;
    });
    return { other, holder };
  };
  const first = filled();
  const store = openQueue(path, simulatedProcess());
  const places: string[] = [];
  const turn = waitForTurn(
    await arrival({ defaultCost: 1000 }),
    waitingOn(store, {
      stopped: boundedStop().stopped,
      // A place is said again each time the queue answers after it did not.
      say: (text) => void (text.startsWith("{") && places.push(text)),
    }),
  );
  await until(() => places.length === 1);
  // macOS ends a connection whose file is moved, so the first file is read again by a new one.
  first.other.close();
  renameSync(path, aside);
  const second = filled();
  await until(() => places.length === 2);
  second.other.close();
  renameSync(aside, path);
  await until(() => places.length === 3);
  const back = openQueue(path, simulatedProcess());
  expect(inAct(back, () => back.jobs.waiting())).toHaveLength(1);
  inAct(back, () => back.jobs.remove(first.holder));
  expect(await turn).toMatchObject({ outcome: "started" });
  expect(inAct(back, () => back.jobs.waiting())).toEqual([]);
  for (const one of [store, back]) one.close();
  rmSync(folder, { recursive: true });
});

test("a job whose variables name only the row of a job that runs goes inside it", async () => {
  const store = openQueue(":memory:", simulatedProcess());
  const holder = inAct(store, () => {
    const id = store.jobs.add(job({ defaultCost: 1000 }));
    store.jobs.start(id, 1000, readingAgo(0));
    return id;
  });
  const arriving = {
    identity: identity({ defaultCost: 1000 }),
    givenCost: null,
    ofWrapper: false,
    parent: markOf({ [JOB_VARIABLE]: String(holder) }),
    fresh: false,
    readContent: reads(undefined),
  };
  const turn = await waitForTurn(
    await enterQueue(arriving),
    waitingOn(store, {
      stopped: boundedStop().stopped,
    }),
  );
  expect(turn.outcome).toBe("inside");
});

test("a turn without an answer is said, then asked again", async () => {
  const said: string[] = [];
  const turn = await wait(failsOnce(new NoAnswer("the queue is busy")), said);
  expect(turn.outcome).toBe("started");
  expect(said).toEqual(["the queue is busy, trying again"]);
});

test.each(["its row", "the whole database"])("a waiter arrives again without %s", async (lost) => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const path = join(folder, "queue.db");
  const other = openQueue(path, simulatedProcess());
  // Neither fits beside the other.
  const large = job({ defaultCost: 1000 });
  inAct(other, () => other.jobs.start(other.jobs.add(large), 1000, clock.now()));

  const store = openQueue(path, simulatedProcess());
  const said: string[] = [];
  const turn = waitForTurn(
    await arrival({ defaultCost: 1000 }),
    waitingOn(store, {
      say: (text) => said.push(text),
    }),
  );
  await until(() => said.length === 1);
  expect(parseJson(said[0] ?? "")).toMatchObject({ place: 1, of: 1, cost: 1000 });
  const [first] = inAct(other, () => other.jobs.waiting());
  if (lost === "its row") {
    inAct(other, () => {
      for (const { id } of storedJobs(other)) other.jobs.remove(id);
    });
  } else {
    rmSync(path);
  }

  expect(await turn).toMatchObject({ outcome: "started" });
  const running = inAct(store, () => store.jobs.running());
  expect(running).toMatchObject([{ startedAt: expect.any(Number), cost: 1000 }]);
  expect(running[0]?.id).toBeGreaterThan(first?.id ?? Number.POSITIVE_INFINITY);
  for (const one of [store, other]) one.close();
  rmSync(folder, { recursive: true });
});

describe("the pause of a waiting job before it asks again", () => {
  /** Waits until it has said `lines` lines, then stops: what it said, and the pauses it asked for, in milliseconds. */
  async function pausesOf(
    store: StoredQueue,
    {
      lines = 1,
      readContent,
      placeBeside = NO_PLACE_BESIDE,
      onFirstLine = () => {},
    }: {
      lines?: number;
      readContent?: ContentReader;
      placeBeside?: PlaceBeside;
      onFirstLine?: () => void;
    } = {},
  ) {
    const said: string[] = [];
    const stopped = Promise.withResolvers<NodeJS.Signals>();
    const say = (text: string) => {
      said.push(text);
      if (said.length === 1) onFirstLine();
      if (said.length === lines) stopped.resolve("SIGTERM");
    };
    const arrived = await arrival({ defaultCost: 1000 }, readContent);
    const within = spyOn(timing, "within");
    try {
      const waiting = waitingOn(store, { stopped: stopped.promise, say, placeBeside });
      expect(await waitForTurn(arrived, waiting)).toEqual({ outcome: "stopped" });
      return { said, pauses: within.mock.calls.map(([milliseconds]) => milliseconds) };
    } finally {
      within.mockRestore();
      store.close();
    }
  }

  /** A queue where a job of these files fills the memory, and `ahead` others wait for it. */
  function filled<S extends StoredQueue>(store: S, ahead = 0, key: string | null = null): S {
    inAct(store, () => {
      const holder = store.jobs.add({ ...job({ defaultCost: 1000 }), content: key });
      store.jobs.start(holder, 1000, clock.now());
      for (let at = 0; at < ahead; at++)
        store.jobs.add(job({ defaultCost: 1000, session: 2 + at }));
    });
    return store;
  }

  test.each([
    [1, POLL_PER_PLACE],
    [2, 2 * POLL_PER_PLACE],
    [8, POLL],
    [100, POLL],
  ])("at place %i of the queue it is %i ms", async (place, pause) => {
    const store = filled(openQueue(":memory:", simulatedProcess()), place - 1);
    // One more behind, so that its place is not the length of the queue: each session is served in its turn, the one
    // that asks before the last.
    const behind = 1 + place;
    inAct(store, () => {
      store.jobs.add(job({ defaultCost: 1000, session: behind }));
      for (let session = 2; session < behind; session++)
        store.turns.serve(session, Date.now() - 3 * MINUTE);
      store.turns.serve(job().session, Date.now() - 2 * MINUTE);
      store.turns.serve(behind, Date.now() - MINUTE);
    });
    const { said, pauses } = await pausesOf(store);
    expect(parseJson(said[0] ?? "")).toMatchObject({ place, of: place + 1 });
    expect(pauses).toEqual([pause]);
  });

  test.each([
    ["a queue that does not answer", new NoAnswer("the queue is busy"), "impossible"],
    ["a queue that cannot be used", new Unusable("the queue cannot be used"), "held"],
  ] as const)("is the whole poll for %s, whatever its place was", async (_, problem, take) => {
    const store = filled(lostOnce(problem));
    const { pauses } = await pausesOf(store, {
      lines: 2,
      onFirstLine: () => store.lose(),
      placeBeside: { take: () => take },
    });
    expect(pauses).toEqual([POLL_PER_PLACE, POLL]);
  });

  test("is the whole poll for a job that waits for the result of the same check", async () => {
    const store = filled(openQueue(":memory:", simulatedProcess()), 0, "A");
    const { said, pauses } = await pausesOf(store, { readContent: reads(content("A")) });
    expect(said[0]).toContain("the same check is already in the queue");
    expect(pauses).toEqual([POLL]);
  });
});

describe("a job that arrives behind others that have not asked yet", () => {
  const machine = (pressure: Pressure): Machine => ({ ...MACHINE, pressure });

  /** The place of the waiting job of each session on the live screen, read from the queue as it stands. */
  function placesOnScreen(store: StoredQueue): Map<number, number> {
    const here = machine("normal");
    const now = clock.now();
    const state = inAct(store, () => ({ ...queueState(store, now), now }));
    const view = viewOf(state, here, () => ({
      used: null,
      usedComplete: false,
    }));
    const sessions = groupBySession(
      { ...view, now: state.now, running: [], finished: new Map() },
      new Map(),
    );
    return new Map(sessions.flatMap((one) => one.waiting.map((wait) => [one.pid, wait.place])));
  }

  /** Arrives behind jobs of these costs, each of its own session, and gives up at the first wait. */
  async function arriveBehind(
    costs: number[],
    cost: number,
    { pressure = "normal", spent }: { pressure?: Pressure; spent?: number } = {},
  ) {
    const store = openQueue(":memory:", simulatedProcess());
    inAct(store, () => {
      for (const [n, defaultCost] of costs.entries()) {
        store.jobs.add(job({ defaultCost, session: 2 + n }));
      }
      // The turn of this session has been refused for as long as jobs may pass it.
      if (spent !== undefined) {
        store.turns.keepRefusal(
          refusedSince(
            HEAD_PATIENCE,
            { session: spent, commandId: commandIdOf(taskNamed("task").text) },
            cost,
          ),
        );
      }
    });
    const said: string[] = [];
    const first = Promise.withResolvers<NodeJS.Signals>();
    const say = (text: string) => {
      said.push(text);
      first.resolve("SIGTERM");
    };
    const turn = await waitForTurn(
      await arrival({ defaultCost: cost }),
      waitingOn(store, { stopped: first.promise, say }),
      () => ({ ...SENSED, pressure }),
    );
    const started = inAct(store, () => store.jobs.running()).map((one) => one.cost);
    const screen = placesOnScreen(store);
    store.close();
    return { turn, started, said: said.map((text) => parseJson(text)), screen };
  }

  test("a start says under what pressure the machine let it", async () => {
    const { turn } = await arriveBehind([], 3, { pressure: "warning" });
    expect(turn).toMatchObject({ outcome: "started", pressure: "warning" });
  });

  test("starts at once when all of them fit together", async () => {
    const { turn, started } = await arriveBehind([4], 3);
    expect(turn).toMatchObject({ outcome: "started", cost: 3 });
    expect(started).toEqual([3]);
  });

  test("waits when their places are all there is, though nothing runs", async () => {
    const { turn, started, said } = await arriveBehind([6, 6], 3);
    expect(turn).toEqual({ outcome: "stopped" });
    expect(started).toEqual([]);
    // The same figure serve weighs it by: 6 + 6 + 3 against the 13.6 GB of the queue.
    expect(said).toMatchObject([
      {
        place: 3,
        of: 3,
        cost: 3,
        station: {
          kind: "refused",
          reason: { why: "memory", gb: expect.closeTo(1.4) },
          passable: HEAD_PATIENCE,
        },
      },
    ]);
  });

  test("waits behind the head, which it names by its place, and says the reason of that head, not as its own", async () => {
    // 4 GB starts (place 1), 15 GB needs more than may be booked and waits for the queue to be empty (place 2, the head), and it is third.
    const { turn, said } = await arriveBehind([4, 15], 3, { spent: 3 });
    expect(turn).toEqual({ outcome: "stopped" });
    expect(said).toMatchObject([
      {
        place: 3,
        of: 3,
        station: { kind: "behind", place: 2, ahead: { why: "alone", big: "itself" } },
      },
    ]);
  });

  test("names the head by its place, however many jobs stand between the head and this one", async () => {
    // 4 GB starts (1), 15 GB is the head (2), 2 GB is behind it (3), and this job is fourth.
    const { turn, said } = await arriveBehind([4, 15, 2], 3, { spent: 3 });
    expect(turn).toEqual({ outcome: "stopped" });
    expect(said).toMatchObject([
      {
        place: 4,
        of: 4,
        station: { kind: "behind", place: 2, ahead: { why: "alone", big: "itself" } },
      },
    ]);
  });

  test("the line an agent reads and the live screen agree on every place, the head's included", async () => {
    const HEAD_SESSION = 4;
    const { said, screen } = await arriveBehind([0.2, 4, 15, 2], 3, { spent: HEAD_SESSION });
    expect(screen.get(1)).toBeDefined();
    expect(screen.get(HEAD_SESSION)).toBeDefined();
    expect(said).toMatchObject([
      { place: screen.get(1), station: { kind: "behind", place: screen.get(HEAD_SESSION) } },
    ]);
  });

  test("waits when the machine is short of memory", async () => {
    const { turn, said } = await arriveBehind([8], 3, { pressure: "warning" });
    expect(turn).toEqual({ outcome: "stopped" });
    expect(said).toMatchObject([
      { place: 2, of: 2, station: { kind: "refused", reason: { why: "short of memory" } } },
    ]);
  });

  test("waits for the job that starts first when the machine is out of memory", async () => {
    const { turn, said } = await arriveBehind([4], 3, { pressure: "critical" });
    expect(turn).toEqual({ outcome: "stopped" });
    expect(said).toMatchObject([
      { place: 2, of: 2, station: { kind: "refused", reason: { why: "out of memory" } } },
    ]);
  });
});

describe("the patience of a head", () => {
  const HEAD_SESSION = 9;

  /** A queue of 13.6 GB of which a running job holds 4, so that 11 GB is refused and 3 GB fits. */
  function held(): StoredQueue {
    const store = openQueue(":memory:", simulatedProcess());
    inAct(store, () =>
      store.jobs.start(store.jobs.add(job({ defaultCost: 4, session: 2 })), 4, clock.now()),
    );
    return store;
  }

  const sinceOf = (store: StoredQueue, session: number) =>
    inAct(store, () => store.turns.refusals()).find((one) => one.session === session)?.since;

  /** Arrives, and leaves at the first thing it is told. */
  async function ask(store: StoredQueue, cost: number, session: number) {
    const said: string[] = [];
    const first = Promise.withResolvers<NodeJS.Signals>();
    const say = (text: string) => {
      said.push(text);
      first.resolve("SIGTERM");
    };
    const turn = await waitForTurn(
      await arrival({ defaultCost: cost, session }),
      waitingOn(store, { stopped: first.promise, say }),
      () => SENSED,
    );
    return { turn, said: said.map((text) => parseJson(text)) };
  }

  test("begins at its first refusal, and no later poll moves it", async () => {
    const store = held();
    await ask(store, 11, HEAD_SESSION);
    const first = sinceOf(store, HEAD_SESSION);
    expect(first).toBeDefined();
    await ask(store, 12, HEAD_SESSION);
    expect(sinceOf(store, HEAD_SESSION)).toEqual(first);
    store.close();
  });

  test("is recorded by the poll that starts a job past the head", async () => {
    const store = held();
    inAct(store, () => store.jobs.add(job({ defaultCost: 11, session: HEAD_SESSION })));
    const { turn } = await ask(store, 3, 3);
    expect(turn).toMatchObject({ outcome: "started" });
    expect(sinceOf(store, HEAD_SESSION)).toBeDefined();
    store.close();
  });

  test("a session never served keeps its turn when its job is cancelled and asked again", async () => {
    let elapsed = 0;
    const time = spyOn(clock, "now").mockImplementation(() => readingAt(elapsed));
    const store = held();
    await ask(store, 11, HEAD_SESSION);
    inAct(store, () => {
      for (const { id } of store.jobs.waiting()) store.jobs.remove(id);
    });
    elapsed += MINUTE;
    inAct(store, () => store.jobs.add(job({ defaultCost: 11, queuedAt: clock.now().wall })));
    elapsed += MINUTE;
    const again = await ask(store, 11, HEAD_SESSION);
    time.mockRestore();
    expect(again.said).toMatchObject([{ place: 1, of: 2 }]);
    store.close();
  });

  test("stays with the command line when the job is cancelled and queued again", async () => {
    const store = held();
    const commandId = commandIdOf(taskNamed("task").text);
    const key = { session: HEAD_SESSION, commandId };
    inAct(store, () => store.turns.keepRefusal(refusedSince(HEAD_PATIENCE, key, 11)));
    await ask(store, 11, HEAD_SESSION);
    inAct(store, () => {
      for (const { id } of store.jobs.waiting()) store.jobs.remove(id);
    });
    const again = await ask(store, 11, HEAD_SESSION);
    expect(again.said).toMatchObject([{ station: { kind: "refused" } }]);
    expect(again.said).toMatchObject([{ station: { passable: 0 } }]);
    store.close();
  });
});

test("a job that starts before an older one of its session leaves it the turn", async () => {
  const store = openQueue(":memory:", simulatedProcess());
  inAct(store, () => {
    store.jobs.add(job({ defaultCost: 0.1 }));
    store.turns.serve(1, 5);
  });
  const ask = async () =>
    waitForTurn(await arrival({ defaultCost: 0.1 }), waitingOn(store), () => SENSED);
  expect(await ask()).toMatchObject({ outcome: "started" });
  expect(inAct(store, () => store.turns.servedAt(1))).toBe(5);
  inAct(store, () => {
    for (const { id } of store.jobs.waiting()) store.jobs.remove(id);
  });
  expect(await ask()).toMatchObject({ outcome: "started" });
  expect(inAct(store, () => store.turns.servedAt(1))).toBeGreaterThan(5);
  store.close();
});

test("a stop is heard while nothing answers", async () => {
  const store = failsOnce(new NoAnswer("the queue is busy"));
  expect(await wait(store, [], Promise.resolve<NodeJS.Signals>("SIGTERM"))).toEqual({
    outcome: "stopped",
  });
});

test("a bug is not waited out", async () => {
  expect(wait(failsOnce(new Error("bug")), [])).rejects.toThrow("bug");
});

test("a started turn says its estimate and when it started", async () => {
  const store = openQueue(":memory:", simulatedProcess());
  const before = clock.now();
  const turn = await waitForTurn(await arrival({ defaultCost: 0.1 }), waitingOn(store));
  expect(turn).toMatchObject({ outcome: "started", cost: 0.1 });
  expect(turn.outcome === "started" && turn.started.wall).toBeGreaterThanOrEqual(before.wall);
  expect(turn.outcome === "started" && turn.started.awake).toBeGreaterThanOrEqual(awakeOf(before));
  store.close();
});

test("a pass is confirmed by a read: the one write of its turn is its history", async () => {
  const store = countingStore(":memory:", simulatedProcess());
  inAct(store, () => store.passes.savePass("content", Date.now()));
  store.writes = 0;
  const turn = await waitForTurn(await arrival({}, reads(content("content"))), waitingOn(store));
  expect(turn.outcome).toBe("passed");
  expect(store.writes).toBe(1);
  store.close();
});

test("a pass that answers leaves a kept entry in the transaction that reads it", async () => {
  const store = openQueue(":memory:", simulatedProcess());
  inAct(store, () => store.runs.saveRun(taskNamed("task"), { peak: 3, showsNeed: true }));
  inAct(store, () =>
    store.history.remember(
      {
        task: taskNamed("task"),
        session: 1,
        class: "other",
        outcome: "passed",
        waited: spanOf(0),
        ran: spanOf(40_000_000, 40_000),
        peak: 3,
        estimate: 3,
        strain: null,
        peakedAwake: null,
        pressureAtStart: null,
        processor: null,
      },
      Date.now(),
    ),
  );
  inAct(store, () => store.passes.savePass("content", Date.now()));
  const queued = readingAgo(250);
  const turn = await waitForTurn(
    await arrival({}, reads(content("content")), false, () => queued),
    waitingOn(store),
  );
  expect(turn).toEqual({ outcome: "passed", content: content("content") });
  const [, kept] = inAct(store, () => store.history.finishedIn(EVER));
  expect(kept).toMatchObject({
    outcome: "kept",
    ran: spanOf(40_000_000, 40_000),
    peak: null,
    estimate: 3,
  });
  expect(kept?.waited.wall).toBeGreaterThanOrEqual(250);
  expect(kept?.waited.awake).toBeGreaterThanOrEqual(250);
  expect(inAct(store, () => storedJobs(store))).toEqual([]);
  store.close();
});

test("a history that cannot be written is said, and the pass still answers", async () => {
  const store = openQueue(":memory:", simulatedProcess());
  inAct(store, () => store.passes.savePass("content", Date.now()));
  inAct(store, () => store.close);
  const said: string[] = [];
  store.history.remember = () => {
    throw new Error("disk full");
  };
  const turn = await waitForTurn(
    await arrival({}, reads(content("content"))),
    waitingOn(store, {
      say: (text) => said.push(text),
    }),
  );
  expect(turn).toEqual({ outcome: "passed", content: content("content") });
  expect(said).toEqual(["the queue has not recorded this job in its history: disk full"]);
  store.close();
});

describe("the factory of the arrival", () => {
  const BEFORE = readingAgo(1000);
  const AFTER = readingAgo(0);

  /** An entry whose read happens between two readings of the clock: the first is not the instant of entry. */
  async function entered(fresh: boolean) {
    let read = false;
    const readContent: ContentReader = async () => {
      read = true;
      return content("read");
    };
    const now = () => (read ? AFTER : BEFORE);
    return enterQueue(
      {
        identity: identity(),
        givenCost: null,
        ofWrapper: false,
        parent: { run: undefined, id: 7 },
        fresh,
        readContent,
      },
      now,
    );
  }

  test("the instant of entry is taken after the first read, so it is the time in the queue only", async () => {
    const arrived = await entered(false);
    expect(arrived.job.queuedAt).toBe(AFTER.wall);
    expect(arrived.job.queuedAwake).toBe(AFTER.awake);
  });

  test("its content is what the reader answered, and the reader is kept for the rereads", async () => {
    const arrived = await entered(true);
    expect(arrived.content).toEqual(content("read"));
    expect(await arrived.readContent()).toEqual(content("read"));
    expect(arrived).toMatchObject({ parent: { run: undefined, id: 7 }, fresh: true });
  });

  test("it reads once and makes no row of the job: the key belongs to the turn", async () => {
    const read = reads(content("A"), content("B"));
    const arrived = await arrival({}, read);
    expect(read.calls()).toBe(1);
    expect(arrived.content).toEqual(content("A"));
    expect(arrived.job).not.toHaveProperty("content");
  });

  test("an arrival is made only here: the same fields built by hand are no Arrival, by type", async () => {
    const { job, content: read, parent, fresh, readContent } = await entered(false);
    const byHand = { job, content: read, parent, fresh, readContent };
    // Without the brand that only `enterQueue` holds, this type would be `true` and the line would not compile.
    const byHandIsAnArrival: typeof byHand extends Arrival ? true : false = false;
    expect(byHandIsAnArrival).toBe(false);
  });
});

test("a clock set back never gives a negative wait", async () => {
  const store = openQueue(":memory:", simulatedProcess());
  inAct(store, () => store.passes.savePass("content", Date.now()));
  const queued = readingAgo(-60_000);
  await waitForTurn(
    await arrival({}, reads(content("content")), false, () => queued),
    waitingOn(store),
  );
  expect(inAct(store, () => store.history.finishedIn(EVER))).toMatchObject([
    { outcome: "kept", waited: spanOf(0, null) },
  ]);
  store.close();
});

describe("a pass answers for the files as they are when it answers", () => {
  const A = content("A");
  const B = content("B");

  /** A store where these keys have passed, and what a job with this reader is told. */
  async function arriveWith(
    passed: string[],
    readContent: ContentReader,
    options: { fresh?: boolean; store?: StoredQueue } = {},
  ) {
    const store = options.store ?? openQueue(":memory:", simulatedProcess());
    for (const key of passed) inAct(store, () => store.passes.savePass(key, Date.now()));
    const said: string[] = [];
    const turn = await waitForTurn(
      await arrival({ defaultCost: 0.1 }, readContent, options.fresh),
      waitingOn(store, {
        say: (text) => said.push(text),
      }),
      () => SENSED,
    );
    const kept = inAct(store, () => store.history.finishedIn(EVER)).filter(
      (one) => one.outcome === "kept",
    );
    store.close();
    return { turn, said, kept };
  }

  test("files edited since the pass was found run, and are what the turn is about", async () => {
    const read = reads(A, B);
    const { turn, said, kept } = await arriveWith(["A"], read);
    expect(turn).toMatchObject({ outcome: "started", content: B });
    expect(kept).toEqual([]);
    expect(said).toEqual([CHANGED]);
    // Once for the arrival, once for the pass: a job that kept the old key would read again and again.
    expect(read.calls()).toBe(2);
  });

  test("files edited to others that have passed answer for those", async () => {
    const read = reads(A, B);
    const { turn, kept } = await arriveWith(["A", "B"], read);
    expect(turn).toEqual({ outcome: "passed", content: B });
    expect(kept).toHaveLength(1);
    expect(read.calls()).toBe(3);
  });

  test("files that are the same answer, after one more reading", async () => {
    const read = reads(A);
    const { turn, said, kept } = await arriveWith(["A"], read);
    expect(turn).toEqual({ outcome: "passed", content: A });
    expect(kept).toHaveLength(1);
    expect(said).toEqual([]);
    expect(read.calls()).toBe(2);
  });

  test("the wait of a kept pass is its time in the queue, and no reading of the files", async () => {
    const onTest = testClock(clock.now());
    const time = spyOn(clock, "now").mockImplementation(() => onTest.now());
    const slow: ContentReader = async () => {
      onTest.run(SECOND);
      return A;
    };
    try {
      const { kept } = await arriveWith(["A"], slow);
      expect(kept).toMatchObject([{ waited: spanOf(0) }]);
    } finally {
      time.mockRestore();
    }
  });

  test("a follower whose leader passes while the files changed runs, and keeps no pass", async () => {
    const store = openQueue(":memory:", simulatedProcess());
    inAct(store, () => store.jobs.add(job({ content: "A", defaultCost: 1 })));
    let files = A;
    const said: string[] = [];
    const turn = waitForTurn(
      await arrival(
        { defaultCost: 0.1 },
        counting(() => files),
      ),
      waitingOn(store, {
        say: (text) => said.push(text),
      }),
      () => SENSED,
    );
    await until(() => said.length === 1);
    expect(said[0]).toContain("already in the queue for this content");
    files = B;
    inAct(store, () => store.passes.savePass("A", Date.now()));
    expect(await turn).toMatchObject({ outcome: "started", content: B });
    expect(inAct(store, () => store.history.finishedIn(EVER))).toEqual([]);
    expect(said).toHaveLength(2);
    expect(said[1]).toBe(CHANGED);
    store.close();
  });

  test.each([
    ["at its arrival", reads(undefined)],
    ["before the pass answers", reads(A, undefined)],
  ])("files that cannot be told %s run, and keep no pass", async (_, read) => {
    const { turn, kept } = await arriveWith(["A"], read);
    expect(turn).toMatchObject({ outcome: "started", content: undefined });
    expect(kept).toEqual([]);
  });

  test("the files are read before the history says the pass was kept", async () => {
    const store = openQueue(":memory:", simulatedProcess());
    const events: string[] = [];
    const remember = store.history.remember.bind(store);
    store.history.remember = (...given) => {
      events.push("remember");
      return remember(...given);
    };
    const read = reads(A);
    const spied: ContentReader = async () => {
      events.push("read");
      return read();
    };
    await arriveWith(["A"], spied, { store });
    expect(events).toEqual(["read", "read", "remember"]);
  });

  test("a pass forgotten while the files are read again is not answered", async () => {
    const store = openQueue(":memory:", simulatedProcess());
    let calls = 0;
    const forgetting: ContentReader = async () => {
      if (calls++ > 0) inAct(store, () => store.passes.forgetPass("A"));
      return A;
    };
    const { turn, kept } = await arriveWith(["A"], forgetting, { store });
    expect(turn).toMatchObject({ outcome: "started", content: A });
    expect(kept).toEqual([]);
    expect(calls).toBe(2);
  });

  test.each([
    ["nothing passed", [], false],
    ["the job is fresh", ["A"], true],
  ])("the files are read once when %s", async (_, passed, fresh) => {
    const read = reads(A);
    const { turn, kept } = await arriveWith(passed, read, { fresh });
    expect(turn).toMatchObject({ outcome: "started", content: A });
    expect(kept).toEqual([]);
    expect(read.calls()).toBe(1);
  });
  test("files that keep changing are told once, and each turn is a poll", async () => {
    const C = content("C");
    const store = openQueue(":memory:", simulatedProcess());
    for (const key of ["A", "B", "C"]) inAct(store, () => store.passes.savePass(key, Date.now()));
    const said: string[] = [];
    const read = reads(A, B, C);
    const within = spyOn(timing, "within");
    /** How many pauses the job had asked for at each read of the files, and when each was made. */
    const pausedBefore: number[] = [];
    const readAt: number[] = [];
    const counted: ContentReader = async () => {
      pausedBefore.push(within.mock.calls.length);
      readAt.push(clock.now().local);
      return read();
    };
    const turn = await waitForTurn(
      await arrival({ defaultCost: 0.1 }, counted),
      waitingOn(store, {
        say: (text) => said.push(text),
      }),
    );
    const pauses = within.mock.calls.map(([milliseconds]) => milliseconds);
    within.mockRestore();
    expect(turn).toEqual({ outcome: "passed", content: C });
    expect(said).toEqual([CHANGED]);
    // The arrival read, then one read for each pass found: the first follows the arrival at once, and each change
    // after it waits a poll before the next arrival.
    expect(pausedBefore).toEqual([0, 0, 1, 2]);
    expect(pauses).toEqual([POLL, POLL]);
    // A pause asked is not a pause ended. A lower bound, which a busy machine only helps.
    const [, second = 0, third = 0, fourth = 0] = readAt;
    expect(third - second).toBeGreaterThanOrEqual(POLL);
    expect(fourth - third).toBeGreaterThanOrEqual(POLL);
    store.close();
  });

  test.each([
    ["files that changed", reads(A, B)],
    ["files that cannot be told", reads(A, undefined)],
    ["a pass taken back", undefined],
  ])("a stop is answered at the turn of %s", async (_, read) => {
    const store = openQueue(":memory:", simulatedProcess());
    inAct(store, () => store.passes.savePass("A", Date.now()));
    const reader =
      read ??
      counting((call) => {
        if (call > 0) inAct(store, () => store.passes.forgetPass("A"));
        return A;
      });
    const turn = await waitForTurn(
      await arrival({ defaultCost: 0.1 }, reader),
      waitingOn(store, {
        stopped: Promise.resolve("SIGTERM"),
      }),
    );
    expect(turn).toEqual({ outcome: "stopped" });
    store.close();
  });
});

describe("the weight of a job", () => {
  const MEASURED = 2;
  const PASSES = 3;
  const BELOW_BY = 0.25;
  /** Milliseconds in which a wait polls several times. */
  const POLLS_LATER = 1_500;

  /** A store whose "task" passed enough times at `MEASURED` GB, and a job that runs and leaves no room. */
  function busy(): StoredQueue {
    const store = openQueue(":memory:", simulatedProcess());
    inAct(store, () => {
      for (let run = 0; run < PASSES; run++) {
        store.runs.saveRun(taskNamed("task"), { peak: MEASURED, showsNeed: true });
      }
      store.jobs.start(store.jobs.add(job({ task: taskNamed("big") })), 1000, clock.now());
    });
    return store;
  }

  async function enter(store: StoredQueue, givenCost: number | null) {
    const lines: string[] = [];
    const stop = Promise.withResolvers<NodeJS.Signals>();
    const arrived = await arrival(
      { defaultCost: 7 },
      reads(undefined),
      false,
      undefined,
      givenCost,
    );
    const waiting = waitingOn(store, { stopped: stop.promise, say: (text) => lines.push(text) });
    const turn = waitForTurn(arrived, waiting, () => SENSED);
    await until(() => lines.some((line) => line.includes('"place"')));
    return {
      lines,
      weights: () => inAct(store, () => store.jobs.waiting().map((one) => one.weight)),
      async stop() {
        stop.resolve("SIGTERM");
        await turn;
      },
    };
  }

  test("is decided when it enters and no later run changes it", async () => {
    const store = busy();
    const entered = await enter(store, null);
    expect(entered.weights()).toEqual([MEASURED]);
    inAct(store, () =>
      store.runs.saveRun(taskNamed("task"), { peak: MEASURED * 4, showsNeed: true }),
    );
    expect(inAct(store, () => queueState(store, clock.now())).waiting).toMatchObject([
      { cost: MEASURED },
    ]);
    await entered.stop();
    store.close();
  });

  const saidOverruled = (lines: string[]) => lines.filter((line) => line.includes("overruled"));

  test("is the cost its caller gives, above what its runs measured", async () => {
    const store = busy();
    const entered = await enter(store, MEASURED * 2);
    expect(entered.weights()).toEqual([MEASURED * 2]);
    expect(saidOverruled(entered.lines)).toEqual([]);
    await entered.stop();
    store.close();
  });

  test("is what its runs measured when they showed more than its caller gives, said once", async () => {
    const store = busy();
    const entered = await enter(store, MEASURED - BELOW_BY);
    expect(entered.weights()).toEqual([MEASURED]);
    await until(() => entered.lines.length > 1);
    // A few polls of the same wait say it no more.
    await Bun.sleep(POLLS_LATER);
    expect(saidOverruled(entered.lines)).toEqual([
      `${MEASURED - BELOW_BY} overruled by ${MEASURED}`,
    ]);
    await entered.stop();
    store.close();
  });

  test("is what its runs measured in the row of a pass, not what its caller gives", async () => {
    const store = busy();
    inAct(store, () => store.passes.savePass("content", Date.now()));
    const arrived = await arrival(
      {},
      reads(content("content")),
      false,
      undefined,
      MEASURED - BELOW_BY,
    );
    const turn = await waitForTurn(arrived, waitingOn(store), () => SENSED);
    expect(turn).toMatchObject({ outcome: "passed" });
    expect(inAct(store, () => store.history.finishedIn(EVER))).toMatchObject([
      { outcome: "kept", estimate: MEASURED },
    ]);
    store.close();
  });

  test("is the cost its caller gives again after one newer run that needed no more", async () => {
    const store = busy();
    const given = MEASURED - BELOW_BY;
    inAct(store, () => store.runs.saveRun(taskNamed("task"), { peak: given, showsNeed: true }));
    const entered = await enter(store, given);
    expect(entered.weights()).toEqual([given]);
    expect(saidOverruled(entered.lines)).toEqual([]);
    await entered.stop();
    store.close();
  });
});

// Beside nothing the first of the order always starts: a job told to wait then waits for one that does not come.
describe("a job that waits while nothing runs", () => {
  /** Neither of two fits beside the other. */
  const LARGE = 9;

  /**
   * A job waits behind one that holds the turn and never asks, on a clock that its own pauses move: `pausing` says
   * what else happens at each of them.
   */
  async function behindOneThatNeverAsks(
    pausing: (ask: number, store: LostOnce, time: TestClock) => void = () => {},
  ) {
    // A job asks twice a second at place 2, and reads the clock at each look.
    const time = testClock(readingAt(0), 20 * (TURN_KEPT / POLL_PER_PLACE));
    const store = lostOnce(new NoAnswer("the queue is busy"));
    inAct(store, () => store.jobs.add(job({ defaultCost: LARGE, session: 2 })));
    const real = timing.within;
    let asks = 0;
    const spies = [
      spyOn(clock, "now").mockImplementation(() => time.now()),
      spyOn(timing, "within").mockImplementation((milliseconds, end) => {
        if (milliseconds === 0) return real(0, end);
        time.run(milliseconds);
        pausing(asks++, store, time);
        return real(0, end);
      }),
    ];
    const from = time.now();
    try {
      const turn = await waitForTurn(await arrival({ defaultCost: LARGE }), waitingOn(store));
      const ran = awakeOf(time.now()) - awakeOf(from);
      return { turn, ran };
    } finally {
      for (const spy of spies) spy.mockRestore();
      store.close();
    }
  }

  test("starts once it has seen that for `TURN_KEPT`, and not before", async () => {
    const { turn, ran } = await behindOneThatNeverAsks();
    expect(turn).toMatchObject({ outcome: "started", cost: LARGE });
    expect(ran).toBeGreaterThanOrEqual(TURN_KEPT);
    expect(ran).toBeLessThan(TURN_KEPT + POLL);
  });

  test("counts the time the machine is awake: a sleep is no time in which a turn was not taken", async () => {
    const { ran } = await behindOneThatNeverAsks((ask, _, time) => {
      if (ask === 0) time.sleep(HOUR);
    });
    expect(ran).toBeGreaterThanOrEqual(TURN_KEPT);
  });

  test("counts anew after an ask without an answer, which saw nothing of the queue", async () => {
    const LOST_AT = 10;
    let lost = 0;
    const { turn, ran } = await behindOneThatNeverAsks((ask, store, time) => {
      if (ask !== LOST_AT) return;
      store.lose();
      lost = awakeOf(time.now());
    });
    expect(turn.outcome).toBe("started");
    expect(ran).toBeGreaterThanOrEqual(lost - awakeOf(readingAt(0)) + TURN_KEPT);
  });

  test("counts anew once something has run", async () => {
    const BUSY_AT = 10;
    const FREE_AT = 12;
    let holder = 0;
    let freed = 0;
    const { turn, ran } = await behindOneThatNeverAsks((ask, store, time) => {
      if (ask === BUSY_AT) {
        holder = inAct(store, () => store.jobs.add(job({ defaultCost: 1, session: 3 })));
        inAct(store, () => store.jobs.start(holder, 1, time.now()));
      }
      if (ask === FREE_AT) {
        inAct(store, () => store.jobs.remove(holder));
        freed = awakeOf(time.now());
      }
    });
    expect(turn.outcome).toBe("started");
    expect(ran).toBeGreaterThanOrEqual(freed - awakeOf(readingAt(0)) + TURN_KEPT);
  });
});
