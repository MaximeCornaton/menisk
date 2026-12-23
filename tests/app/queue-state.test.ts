import { expect, test } from "bun:test";
import { thisProcess } from "../../src/adapters/processes.ts";
import { type NewJob, QueueStore } from "../../src/adapters/queue-store.ts";
import { expectedOf } from "../../src/app/queue-state.ts";
import { ANY_COMMAND } from "../../src/domain/default-rules.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import { inAct, shownAs, simulatedProcess, taskFor } from "../support.ts";

const HERE = { repository: undefined, folder: "/" };
const CAPACITY = capacityOf({ memory: 16, cores: 10 });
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
      store.saveRun(taskFor(["tool", file], HERE), { peak: LIGHT, passed: true });
    }
  });
  return store;
}

test("a waiting job no rule describes follows the runs of commands like it, into the small lane", () => {
  const store = taught();
  expect(
    inAct(store, () => expectedOf(store, { ...jobOf({}), task: TASK.text }, CAPACITY)),
  ).toEqual({
    cost: LIGHT,
    lane: "small",
  });
  store.close();
});

test("a waiting job a rule describes keeps the cost of its rule", () => {
  const store = taught();
  expect(
    inAct(store, () =>
      expectedOf(store, { ...jobOf({ class: "tool" }), task: TASK.text }, CAPACITY),
    ),
  ).toEqual({
    cost: RULE_COST,
    lane: "large",
  });
  store.close();
});
