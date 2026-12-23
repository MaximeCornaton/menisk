import { expect, test } from "bun:test";
import { thisProcess } from "../../src/adapters/processes.ts";
import { type NewJob, QueueStore } from "../../src/adapters/queue-store.ts";
import { expectedOf } from "../../src/app/queue-state.ts";
import { ANY_COMMAND } from "../../src/domain/default-rules.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import { taskOf } from "../../src/domain/task.ts";
import { inAct, simulatedProcess } from "../support.ts";

const HERE = { repository: undefined, folder: "/" };
const CAPACITY = capacityOf({ memory: 16, cores: 10 });
const LIGHT = 0.1;
const RULE_COST = 4;

const jobOf = (given: Partial<NewJob>): NewJob => ({
  ...thisProcess(),
  session: 1,
  class: ANY_COMMAND.class,
  task: taskOf(["tool", "new.txt"], HERE),
  line: "tool new.txt",
  folder: "/",
  content: null,
  priority: false,
  defaultCost: RULE_COST,
  givenCost: null,
  timeout: 1,
  queuedAt: 1,
  queuedAwake: 1,
  ...given,
});

function taught(): QueueStore {
  const store = new QueueStore(":memory:", simulatedProcess());
  inAct(store, () => {
    for (const file of ["a.txt", "b.txt", "c.txt"]) {
      store.saveRun(taskOf(["tool", file], HERE), { peak: LIGHT, passed: true });
    }
  });
  return store;
}

test("a waiting job no rule describes follows the runs of commands like it, into the small lane", () => {
  const store = taught();
  expect(inAct(store, () => expectedOf(store, jobOf({}), CAPACITY))).toEqual({
    cost: LIGHT,
    lane: "small",
  });
  store.close();
});

test("a waiting job a rule describes keeps the cost of its rule", () => {
  const store = taught();
  expect(inAct(store, () => expectedOf(store, jobOf({ class: "tool" }), CAPACITY))).toEqual({
    cost: RULE_COST,
    lane: "large",
  });
  store.close();
});

const HEAVY = 9;
const TOLD_SMALL = 0.8;

test("a cost the caller gives stands in for the rule, and for what commands like it needed", () => {
  const store = taught();
  for (const job of [jobOf({ givenCost: HEAVY }), jobOf({ givenCost: HEAVY, class: "tool" })]) {
    expect(inAct(store, () => expectedOf(store, job, CAPACITY))).toEqual({
      cost: HEAVY,
      lane: "large",
    });
  }
  store.close();
});

test("a cost the caller gives never hides what the command was measured to need", () => {
  const store = taught();
  const { task } = jobOf({});
  const expected = (givenCost: number) =>
    inAct(store, () => expectedOf(store, jobOf({ givenCost }), CAPACITY));
  // One run is enough to raise it, three passes to lower it.
  inAct(store, () => store.saveRun(task, { peak: HEAVY, passed: false }));
  expect(expected(TOLD_SMALL)).toEqual({ cost: HEAVY, lane: "large" });
  expect(expected(HEAVY + 1).cost).toBe(HEAVY + 1);
  inAct(store, () => {
    for (let run = 0; run < 3; run++) store.saveRun(task, { peak: HEAVY, passed: true });
  });
  expect(expected(HEAVY + 1)).toEqual({ cost: HEAVY, lane: "large" });
  store.close();
});
