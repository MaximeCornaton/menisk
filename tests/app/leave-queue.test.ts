import { expect, test } from "bun:test";
import { clock } from "../../src/adapters/clock.ts";
import { NoAnswer, Unusable } from "../../src/adapters/no-answer.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { leaveQueue } from "../../src/app/leave-queue.ts";
import type { Attempt } from "../../src/domain/acts.ts";
import { inAct, leftJob, simulatedProcess, testActs } from "../support.ts";

/** A queue whose writes fail with the errors given, one a write, the last of an endless list for ever. */
class Failing extends QueueStore {
  errors: Error[] = [];
  endless: Error | undefined;

  constructor() {
    super(":memory:", simulatedProcess());
  }

  override writeAct<T>(attempt: Attempt, work: () => T): T {
    const error = this.errors.shift() ?? this.endless;
    if (error) throw error;
    return super.writeAct(attempt, work);
  }
}

function leaving() {
  const store = new Failing();
  const id = inAct(store, () => store.add(leftJob(0, clock.now())));
  const said: string[] = [];
  const say = (text: string) => void said.push(text);
  return { store, id, said, queue: { store, acts: testActs(), say } };
}

const running = new Promise<never>(() => {});

test("the row is removed once the queue answers", async () => {
  const { store, id, said, queue } = leaving();
  store.errors = [new Unusable("lost"), new NoAnswer("busy")];
  await leaveQueue(queue, id, running);
  expect(inAct(store, () => store.jobs())).toEqual([]);
  expect(said).toEqual([]);
});

test("it is asked no longer once the command has ended", async () => {
  const { store, id, queue } = leaving();
  store.endless = new Unusable("lost");
  await leaveQueue(queue, id, Promise.reject(new Error("the command failed")));
  store.endless = undefined;
  expect(inAct(store, () => store.jobs())).toHaveLength(1);
});

test("a failure that will not get better is said once, and not asked again", async () => {
  const { store, id, said, queue } = leaving();
  store.errors = [new Error("a bug")];
  await leaveQueue(queue, id, running);
  expect(said).toEqual(["the queue has not recorded this job: a bug"]);
});
