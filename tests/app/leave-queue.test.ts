import { expect, test } from "bun:test";
import { clock } from "../../src/adapters/clock.ts";
import { NoAnswer, Unusable } from "../../src/adapters/no-answer.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { leaveQueue } from "../../src/app/leave-queue.ts";
import type { Attempt } from "../../src/domain/acts.ts";
import { GONE_RUN, inAct, leftJob, simulatedProcess, storedJobs, testActs } from "../support.ts";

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
  const row = { id, run: GONE_RUN };
  return { store, row, said, queue: { store, acts: testActs(), say } };
}

/** Longer than any removal that is asked a few times. */
const OVER_BOUND = 15_000;
/** A command that runs for longer than the test needs: a removal asked for ever ends with it, and the test fails. */
const running = () => Bun.sleep(OVER_BOUND);

const rows = (store: QueueStore) => inAct(store, () => storedJobs(store));

test("the row is removed once the queue answers", async () => {
  const { store, row, said, queue } = leaving();
  store.errors = [new Unusable("lost"), new NoAnswer("busy")];
  await leaveQueue(queue, row, running());
  expect(rows(store)).toEqual([]);
  expect(said).toEqual([]);
});

test("it is asked no longer once the command has ended", async () => {
  const { store, row, queue } = leaving();
  store.endless = new Unusable("lost");
  await leaveQueue(queue, row, Promise.reject(new Error("the command failed")));
  store.endless = undefined;
  expect(rows(store)).toHaveLength(1);
});

test("a failure that will not get better is said once, and not asked again", async () => {
  const { store, row, said, queue } = leaving();
  store.errors = [new Error("a bug")];
  await leaveQueue(queue, row, running());
  expect(said).toEqual(["the queue still holds the row of this command: a bug"]);
});
