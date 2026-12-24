import { describe, expect, test } from "bun:test";
import { Unsupported, Unusable } from "../../src/adapters/no-answer.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { orBeside } from "../../src/app/beside.ts";
import type { PlaceBeside } from "../../src/domain/place-beside.ts";
import { BESIDE_JOB } from "../../src/domain/queue.ts";
import { inAct, leftJob, simulatedProcess } from "../support.ts";

const LOST = new Unusable("the queue cannot be used (SQLITE_NOTADB)");
const UNREADABLE = new Unsupported("this system cannot be read");
/** The id of a job that has a row of its own. */
const PARENT = 7;

/** A wait whose place answers one after the other, the last for ever, and which keeps what it was asked and said. */
function waiting(
  answers: ReturnType<PlaceBeside["take"]>[],
  stopped = new Promise<NodeJS.Signals>(() => {}),
) {
  const said: string[] = [];
  let taken = 0;
  return {
    said,
    taken: () => taken,
    placeBeside: { take: () => answers[Math.min(taken++, answers.length - 1)] ?? "impossible" },
    stopped,
    say: (text: string) => void said.push(text),
  };
}

/** An ask of the queue that throws the errors it is given, one a call, then answers. */
function queue(...errors: Error[]) {
  let asked = 0;
  return {
    asked: () => asked,
    ask: () => {
      const error = errors[asked++];
      if (error) throw error;
      return "answer";
    },
  };
}

describe("what needs the queue", () => {
  test("is answered by a queue that can, and nothing else is asked", async () => {
    const wait = waiting(["taken"]);
    const asked = await orBeside(undefined, queue().ask, wait);
    expect(asked).toEqual({ outcome: "answered", answer: "answer" });
    expect([wait.taken(), wait.said]).toEqual([0, []]);
  });

  test.each(["taken", "impossible"] as const)(
    "runs beside a lost queue when the place is %s",
    async (place) => {
      const asked = await orBeside(undefined, queue(LOST).ask, waiting([place]));
      expect(asked).toEqual({ outcome: "beside", reason: LOST.message });
    },
  );

  test("waits for a held place, says it once, and asks the queue first at each poll", async () => {
    const wait = waiting(["held"]);
    const lost = queue(LOST, LOST);
    const asked = await orBeside(undefined, lost.ask, wait);
    expect(asked).toEqual({ outcome: "answered", answer: "answer" });
    expect([lost.asked(), wait.taken()]).toEqual([3, 2]);
    expect(wait.said).toEqual([`${LOST.message}, so it waits for the command beside the queue`]);
  });

  test("a stop ends the wait", async () => {
    const stopped = Promise.resolve<NodeJS.Signals>("SIGTERM");
    const asked = await orBeside(undefined, queue(LOST, LOST).ask, waiting(["held"], stopped));
    expect(asked).toEqual({ outcome: "stopped" });
  });

  test("of a system that cannot be read starts at once, whoever holds the place", async () => {
    const wait = waiting(["held"]);
    const asked = await orBeside(undefined, queue(UNREADABLE).ask, wait);
    expect(asked).toEqual({ outcome: "beside", reason: UNREADABLE.message });
    expect(wait.taken()).toBe(0);
  });

  test("of a job that has a parent starts beside without asking for the place", async () => {
    const wait = waiting(["held"]);
    const asked = await orBeside(PARENT, queue(LOST).ask, wait);
    expect(asked).toEqual({ outcome: "beside", reason: LOST.message });
    expect(wait.taken()).toBe(0);
  });

  test("of a job inside a command beside the queue asks neither the queue nor the place", async () => {
    const wait = waiting(["held"]);
    const healed = queue();
    const asked = await orBeside(BESIDE_JOB, healed.ask, wait);
    expect(asked.outcome).toBe("beside");
    expect([healed.asked(), wait.taken()]).toEqual([0, 0]);
  });

  test("lets any other failure through", async () => {
    const wait = waiting(["held"]);
    await expect(orBeside(undefined, queue(new Error("a bug")).ask, wait)).rejects.toThrow("a bug");
  });
});

test("the mark of a command beside the queue is the id of no row", () => {
  const store = new QueueStore(":memory:", simulatedProcess());
  expect(inAct(store, () => store.add(leftJob(0)))).toBeGreaterThan(BESIDE_JOB);
});
