import { describe, expect, spyOn, test } from "bun:test";
import { readLimits } from "../../src/adapters/machine.ts";
import { NoAnswer, RefusedFact, Unsupported, Unusable } from "../../src/adapters/no-answer.ts";
import { thisProcess } from "../../src/adapters/processes.ts";
import { system } from "../../src/adapters/system.ts";
import { orBeside } from "../../src/app/beside.ts";
import { pausesUntil } from "../../src/app/next-poll.ts";
import { markOf } from "../../src/domain/job-mark.ts";
import type { PlaceBeside } from "../../src/domain/place-beside.ts";
import { boundedStop, GONE_RUN } from "../support.ts";

const LOST = new Unusable("the queue cannot be used (SQLITE_NOTADB)");
const REFUSED = new RefusedFact("the system refuses to tell its memory pressure");
const UNREADABLE = new Unsupported("this system cannot be read");
const NONE = markOf({});
const BESIDE = { outcome: "beside", limits: readLimits() } as const;

/** A wait whose place answers one after the other, the last for ever, and which keeps what it was asked and said. */
function waiting(answers: ReturnType<PlaceBeside["take"]>[], stopped = boundedStop().stopped) {
  const said: string[] = [];
  let taken = 0;
  return {
    said,
    taken: () => taken,
    placeBeside: { take: () => answers[Math.min(taken++, answers.length - 1)] ?? "impossible" },
    pauses: pausesUntil(stopped),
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
    const asked = await orBeside(NONE, queue().ask, wait);
    expect(asked).toEqual({ outcome: "answered", answer: "answer" });
    expect([wait.taken(), wait.said]).toEqual([0, []]);
  });

  test.each(["taken", "impossible"] as const)(
    "runs beside a lost queue when the place is %s",
    async (place) => {
      const asked = await orBeside(NONE, queue(LOST).ask, waiting([place]));
      expect(asked).toEqual({ ...BESIDE, reason: LOST.message });
    },
  );

  test("waits for a held place, says it once, and asks the queue first at each poll", async () => {
    const wait = waiting(["held"]);
    const lost = queue(LOST, LOST);
    const asked = await orBeside(NONE, lost.ask, wait);
    expect(asked).toEqual({ outcome: "answered", answer: "answer" });
    expect([lost.asked(), wait.taken()]).toEqual([3, 2]);
    expect(wait.said).toEqual([`${LOST.message}, so it waits for the command beside the queue`]);
  });

  test("a stop ends the wait", async () => {
    const stopped = Promise.resolve<NodeJS.Signals>("SIGTERM");
    const asked = await orBeside(NONE, queue(LOST, LOST).ask, waiting(["held"], stopped));
    expect(asked).toEqual({ outcome: "stopped" });
  });

  test("of a system that refuses a fact takes turns beside the queue, as for a lost one", async () => {
    const wait = waiting(["held", "taken"]);
    const asked = await orBeside(NONE, queue(REFUSED, REFUSED).ask, wait);
    expect(asked).toEqual({ ...BESIDE, reason: REFUSED.message });
    expect(wait.said).toEqual([`${REFUSED.message}, so it waits for the command beside the queue`]);
  });

  test("of a system that cannot be read starts at once, whoever holds the place", async () => {
    const wait = waiting(["held"]);
    const asked = await orBeside(NONE, queue(UNREADABLE).ask, wait);
    expect(asked).toEqual({ ...BESIDE, reason: UNREADABLE.message });
    expect(wait.taken()).toBe(0);
  });

  test.each([
    ["a lost queue", LOST],
    ["a refused fact", REFUSED],
  ])("of a run that the system does not name starts at once on %s", async (_, error) => {
    const unnamed = spyOn(system, "startOf").mockImplementation(() => {
      throw new RefusedFact("the system refuses to tell its boot");
    });
    try {
      const wait = waiting(["held"]);
      const asked = await orBeside(NONE, queue(error).ask, wait);
      expect(asked).toEqual({ ...BESIDE, reason: error.message });
      expect([wait.taken(), wait.said]).toEqual([0, []]);
    } finally {
      unnamed.mockRestore();
    }
  });

  test("of a run that is only not named this time still waits for the place", async () => {
    const unnamed = spyOn(system, "startOf").mockImplementation(() => {
      throw new NoAnswer("the system did not tell this time");
    });
    try {
      const wait = waiting(["held", "taken"]);
      const asked = await orBeside(NONE, queue(LOST, LOST).ask, wait);
      expect(asked).toEqual({ ...BESIDE, reason: LOST.message });
      expect(wait.taken()).toBe(2);
    } finally {
      unnamed.mockRestore();
    }
  });

  test("of a job inside a job that runs starts without asking for the place", async () => {
    const wait = waiting(["held"]);
    const asked = await orBeside({ ...NONE, run: thisProcess() }, queue(LOST).ask, wait);
    expect(asked).toEqual({ outcome: "inside", limits: readLimits() });
    expect(wait.taken()).toBe(0);
  });

  test.each([
    ["a job of the queue, which cannot be asked", { ...NONE, id: 7 }],
    ["a job that is gone", { ...NONE, run: GONE_RUN }],
  ])("of a job whose mark names %s takes the place as any job", async (_, mark) => {
    const wait = waiting(["taken"]);
    const asked = await orBeside(mark, queue(LOST).ask, wait);
    expect(asked).toEqual({ ...BESIDE, reason: LOST.message });
    expect(wait.taken()).toBe(1);
  });

  test("lets any other failure through", async () => {
    const wait = waiting(["held"]);
    await expect(orBeside(NONE, queue(new Error("a bug")).ask, wait)).rejects.toThrow("a bug");
  });
});
