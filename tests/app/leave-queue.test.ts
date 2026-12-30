import { expect, spyOn, test } from "bun:test";
import { clock } from "../../src/adapters/clock.ts";
import { NoAnswer, Unusable } from "../../src/adapters/no-answer.ts";
import { openQueue } from "../../src/adapters/queue/queue-store.ts";
import * as timing from "../../src/adapters/within.ts";
import { leaveQueue } from "../../src/app/leave-queue.ts";
import type { Attempt } from "../../src/domain/acts.ts";
import { POLL } from "../../src/domain/queue.ts";
import type { StoredQueue } from "../../src/domain/stored-queue.ts";
import { GONE_RUN, inAct, leftJob, simulatedProcess, storedJobs, testActs } from "../support.ts";

/** A queue whose writes fail with the errors given, one a write, the last of an endless list for ever. */
type Failing = StoredQueue & { errors: Error[]; endless: Error | undefined };

function failingStore(): Failing {
  const store = openQueue(":memory:", simulatedProcess());
  const failing: Failing = {
    ...store,
    errors: [],
    endless: undefined,
    writeAct<T>(attempt: Attempt, work: () => T): T {
      const error = failing.errors.shift() ?? failing.endless;
      if (error) throw error;
      return store.writeAct(attempt, work);
    },
  };
  return failing;
}

function leaving() {
  const store = failingStore();
  inAct(store, () => store.jobs.add(leftJob(0, clock.now())));
  const said: string[] = [];
  const say = (text: string) => void said.push(text);
  return { store, said, queue: { store, acts: testActs(), say } };
}

/** Longer than any removal that is asked a few times. */
const OVER_BOUND = 15_000;
/** A command that runs for longer than the test needs: a removal asked for ever ends with it, and the test fails. */
const running = () => Bun.sleep(OVER_BOUND);

const rows = (store: StoredQueue) => inAct(store, () => storedJobs(store));

test("the row is removed once the queue answers, asked after the whole poll: it has no place", async () => {
  const { store, said, queue } = leaving();
  store.errors = [new Unusable("lost"), new NoAnswer("busy")];
  const within = spyOn(timing, "within");
  try {
    await leaveQueue(queue, GONE_RUN, running());
    expect(within.mock.calls.map(([milliseconds]) => milliseconds)).toEqual([POLL, POLL]);
  } finally {
    within.mockRestore();
  }
  expect(rows(store)).toEqual([]);
  expect(said).toEqual([]);
});

test("it is asked no longer once the command has ended", async () => {
  const { store, queue } = leaving();
  store.endless = new Unusable("lost");
  await leaveQueue(queue, GONE_RUN, Promise.reject(new Error("the command failed")));
  store.endless = undefined;
  expect(rows(store)).toHaveLength(1);
});

test("a failure that will not get better is said once, and not asked again", async () => {
  const { store, said, queue } = leaving();
  store.errors = [new Error("a bug")];
  await leaveQueue(queue, GONE_RUN, running());
  expect(said).toEqual(["the queue still holds the row of this command: a bug"]);
});
