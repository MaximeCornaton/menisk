import { expect, test } from "bun:test";
import { thisProcess } from "../../src/adapters/processes.ts";
import { type NewJob, QueueStore } from "../../src/adapters/queue-store.ts";
import { queueState, type StateReads } from "../../src/app/queue-state.ts";
import { ANY_COMMAND } from "../../src/domain/default-rules.ts";
import { REMEMBERED_RUNS } from "../../src/domain/estimate.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import { at, inAct, shownAs, simulatedProcess, taskFor } from "../support.ts";

const HERE = { repository: undefined, folder: "/" };
const CAPACITY = capacityOf({ memory: 16, cores: 10 });
const LIGHT = 0.1;
const RULE_COST = 4;
const HOUR = 3_600_000;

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
      store.saveRun(taskFor(["tool", file], HERE), { peak: LIGHT, passed: true });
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

test("a row with no weight is weighed as an older menisk does: the runs of the command behind its wrappers say nothing", () => {
  const store = new QueueStore(":memory:", simulatedProcess());
  inAct(store, () => {
    for (let run = 0; run < REMEMBERED_RUNS; run++)
      store.saveRun(taskFor(["tool", "new.txt"], HERE), { peak: LIGHT, passed: true });
    store.add(jobOf({ class: "tool", task: taskFor(["timeout", "60", "tool", "new.txt"], HERE) }));
  });
  expect(waitingOf(store, unweighed(store))).toMatchObject({ cost: RULE_COST, lane: "large" });
  store.close();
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
