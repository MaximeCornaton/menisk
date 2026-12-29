import { describe, expect, test } from "bun:test";
import { thisProcess } from "../../src/adapters/processes.ts";
import { type NewJob, QueueStore } from "../../src/adapters/queue-store.ts";
import { queueState, type StateReads } from "../../src/app/queue-state.ts";
import { ANY_COMMAND } from "../../src/domain/default-rules.ts";
import { REMEMBERED_RUNS } from "../../src/domain/estimate.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import { HOUR } from "../../src/domain/units.ts";
import { at, inAct, shownAs, simulatedProcess, taskFor } from "../support.ts";

const HERE = { repository: undefined, folder: "/" };
const CAPACITY = capacityOf({ memory: 16, cores: 10 }, "balanced");
const LIGHT = 0.1;
const RULE_COST = 4;

const TASK = taskFor(["tool", "new.txt"], HERE);

const jobOf = (given: Partial<NewJob>): NewJob => ({
  ...thisProcess(),
  session: 1,
  class: ANY_COMMAND.class,
  task: TASK,
  line: shownAs(["tool", "new.txt"]),
  folder: "/",
  content: null,
  priority: false,
  defaultCost: RULE_COST,
  weight: RULE_COST,
  timeout: 1,
  queuedAt: 1,
  queuedAwake: 1,
  ...given,
});

function taught(): QueueStore {
  const store = new QueueStore(":memory:", simulatedProcess());
  inAct(store, () => {
    for (const file of ["a.txt", "b.txt", "c.txt"]) {
      store.saveRun(taskFor(["tool", file], HERE), { peak: LIGHT, showsNeed: true });
    }
  });
  return store;
}

/** The state as a row written by an older menisk with no `--cost` gives it: the store reads a row with no weight. */
const unweighed = (store: QueueStore): StateReads => ({
  waiting: () => store.waiting().map((job) => ({ ...job, weight: null })),
  running: () => store.running(),
  past: (task) => store.past(task),
  servedAt: (lane, session) => store.servedAt(lane, session),
  refusals: () => store.refusals(),
});

const NOW = { wall: 2 * HOUR, awake: 160_000 };
const waitingOf = (store: QueueStore, reads: StateReads = store) =>
  at(inAct(store, () => queueState(reads, CAPACITY, NOW)).waiting, 0);

test("a waiting job weighs what it entered with, whatever the runs say since", () => {
  const store = taught();
  inAct(store, () => store.add(jobOf({ weight: 9 })));
  expect(waitingOf(store)).toMatchObject({ cost: 9, lane: "large" });
  store.close();
});

test("a row with no weight, of a command no rule describes, follows the runs of commands like it", () => {
  const store = taught();
  inAct(store, () => store.add(jobOf({})));
  expect(waitingOf(store, unweighed(store))).toMatchObject({ cost: LIGHT, lane: "small" });
  store.close();
});

test("a row with no weight, of a command a rule describes, keeps the cost of its rule", () => {
  const store = taught();
  inAct(store, () => store.add(jobOf({ class: "tool" })));
  expect(waitingOf(store, unweighed(store))).toMatchObject({ cost: RULE_COST, lane: "large" });
  store.close();
});

describe("a row with no weight, behind a wrapper: what this version keeps of the command behind it says nothing", () => {
  const WRAPPED = taskFor(["timeout", "60", "tool", "new.txt"], HERE);
  test.each([
    ["its runs, for a command a rule describes", "tool", "new.txt"],
    ["its runs, for one no rule describes", ANY_COMMAND.class, "new.txt"],
    ["its kind, for one no rule describes", ANY_COMMAND.class, "other.txt"],
  ])("%s", (_name, klass, file) => {
    const store = new QueueStore(":memory:", simulatedProcess());
    inAct(store, () => {
      for (let run = 0; run < REMEMBERED_RUNS; run++)
        store.saveRun(taskFor(["tool", file], HERE), { peak: LIGHT, showsNeed: true });
      store.add(jobOf({ class: klass, task: WRAPPED }));
    });
    expect(waitingOf(store, unweighed(store))).toMatchObject({ cost: RULE_COST, lane: "large" });
    store.close();
  });

  test("its own runs still weigh it", () => {
    const store = new QueueStore(":memory:", simulatedProcess());
    inAct(store, () => {
      for (let run = 0; run < REMEMBERED_RUNS; run++)
        store.saveRun(WRAPPED, { peak: LIGHT, showsNeed: true });
      store.add(jobOf({ class: "tool", task: WRAPPED }));
    });
    expect(waitingOf(store, unweighed(store))).toMatchObject({ cost: LIGHT, lane: "small" });
    store.close();
  });
});

test("a head has been refused for the time the machine was awake, not for what the clock shows", () => {
  const store = taught();
  inAct(store, () => store.add(jobOf({ weight: 9 })));
  expect(waitingOf(store).refusedFor).toBeNull();
  // An hour ago by the wall clock, a minute of it awake.
  const { commandId } = at(
    inAct(store, () => store.waiting()),
    0,
  );
  const began = { wall: HOUR, awake: 100_000 };
  inAct(store, () =>
    store.keepRefusal({
      lane: "large",
      session: 1,
      commandId,
      since: began,
      seen: began,
      weight: 9,
    }),
  );
  expect(waitingOf(store).refusedFor).toBe(60_000);
  store.close();
});

test("each job has the date of its session in its lane, and those not written yet are carried beside", () => {
  const store = new QueueStore(":memory:", simulatedProcess());
  inAct(store, () => {
    store.add(jobOf({ session: 1, queuedAt: 10 }));
    store.add(jobOf({ session: 2, queuedAt: 20 }));
    store.add(jobOf({ session: 2, queuedAt: 30, weight: LIGHT }));
    // The one of the small lane was written before the clock was set back.
    store.serve("large", 2, 5);
    store.serve("small", 2, NOW.wall + HOUR);
  });
  const { waiting, due } = inAct(store, () => queueState(store, CAPACITY, NOW));
  expect(waiting.map(({ servedAt }) => servedAt)).toEqual([10, 5, NOW.wall - 1]);
  expect(due).toEqual([
    { lane: "large", session: 1, at: 10 },
    { lane: "small", session: 2, at: NOW.wall - 1 },
  ]);
  store.close();
});
