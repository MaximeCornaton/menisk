import { describe, expect, test } from "bun:test";
import { Busy, NoAnswer, Unsupported } from "../../src/adapters/no-answer.ts";
import { blocking, performed, whileBusy } from "../../src/app/while-busy.ts";
import { ACT_WAITS, type ActTable, TRY_WAIT } from "../../src/domain/acts.ts";
import { testActs, testClock } from "../support.ts";

const HOUR = 3_600_000;
/** What the lock of a test costs when it fails: less than the wait it was granted, which is what is charged. */
const PER_TRY = 1_000;
/** A budget for the end of a run in a test: three tries, each charged the `TRY_WAIT` it was granted. */
const SHORT = 3 * TRY_WAIT;

/** The table of the program, with the end of a run at three tries. */
const SHORT_TABLE: ActTable = { ...ACT_WAITS, end: { executor: "yielding", wait: SHORT } };

/** A lock that is busy after `PER_TRY` of waiting, as the attempt of an act sees it. */
function busyLock(
  attempt: { acquire(lock: () => void): void },
  machine: { run(ms: number): void },
) {
  attempt.acquire(() => {
    machine.run(PER_TRY);
    throw new Busy("busy");
  });
}

describe("whileBusy, the executor of a yielding act", () => {
  test("a write that finds the queue busy is done again until it works, and says it served once", async () => {
    const acts = testActs();
    let tries = 0;
    const act = acts.run("end", (act) => act);
    const done = await whileBusy(act, () => {
      if (++tries < 4) throw new Busy("busy");
      return "done";
    });
    expect({ done, tries, said: act.reported() }).toEqual({
      done: "done",
      tries: 4,
      said: ["served"],
    });
  });

  test("a queue that stays busy is given up when the lock time of the act is spent, with the error, saying it once", async () => {
    const machine = testClock();
    const act = testActs({ table: SHORT_TABLE, clock: machine }).run("end", (act) => act);
    let tries = 0;
    await expect(
      whileBusy(act, (attempt) => {
        tries += 1;
        busyLock(attempt, machine);
      }),
    ).rejects.toBeInstanceOf(Busy);
    expect({ tries, said: act.reported() }).toEqual({ tries: SHORT / TRY_WAIT, said: ["gave-up"] });
  });

  test("the budget is checked after a try, so that the last one is always made", async () => {
    const machine = testClock();
    const act = testActs({ table: SHORT_TABLE, clock: machine }).run("end", (act) => act);
    let tries = 0;
    await expect(
      whileBusy(act, (attempt) => {
        tries += 1;
        attempt.acquire(() => {
          machine.run(SHORT);
          throw new Busy("busy");
        });
      }),
    ).rejects.toBeInstanceOf(Busy);
    expect(tries).toBe(1);
  });

  test("any other error is not waited for, and reports nothing", async () => {
    for (const error of [new Unsupported("no"), new NoAnswer("no"), new Error("no")]) {
      const act = testActs().run("end", (act) => act);
      let tries = 0;
      await expect(
        whileBusy(act, () => {
          tries++;
          throw error;
        }),
      ).rejects.toBe(error);
      expect({ tries, said: act.reported() }).toEqual({ tries: 1, said: [] });
    }
  });

  test("is refused for a blocking act", async () => {
    const act = testActs().run("history", (act) => act);
    await expect(whileBusy(act, () => "no")).rejects.toThrow("blocks");
  });

  test("a try waits no more than TRY_WAIT, whatever is left", async () => {
    const act = testActs().run("start", (act) => act);
    const waits: number[] = [];
    await whileBusy(act, (attempt) => {
      waits.push(attempt.wait);
    });
    expect(waits).toEqual([TRY_WAIT]);
  });

  test("a calendar that moves does not change what a try costs", async () => {
    for (const move of [HOUR, -HOUR]) {
      const machine = testClock();
      const act = testActs({ table: SHORT_TABLE, clock: machine }).run("end", (act) => act);
      let tries = 0;
      await expect(
        whileBusy(act, (attempt) => {
          tries += 1;
          busyLock(attempt, machine);
          machine.setCalendar(move);
        }),
      ).rejects.toBeInstanceOf(Busy);
      expect(tries).toBe(SHORT / TRY_WAIT);
    }
  });
});

describe("blocking, the executor of a blocking act", () => {
  test("is one try that waits for the whole budget, and says it served once", () => {
    const act = testActs().run("history", (act) => act);
    const waits: number[] = [];
    const done = blocking(act, (attempt) => {
      waits.push(attempt.wait);
      return "done";
    });
    expect({ done, waits, said: act.reported() }).toEqual({
      done: "done",
      waits: [ACT_WAITS.history.wait],
      said: ["served"],
    });
  });

  test("a busy queue is told as it is, and gave-up is said once", () => {
    const act = testActs().run("history", (act) => act);
    expect(() =>
      blocking(act, () => {
        throw new Busy("busy");
      }),
    ).toThrow(Busy);
    expect(act.reported()).toEqual(["gave-up"]);
  });

  test("any other error reports nothing", () => {
    const act = testActs().run("history", (act) => act);
    expect(() =>
      blocking(act, () => {
        throw new Unsupported("no");
      }),
    ).toThrow(Unsupported);
    expect(act.reported()).toEqual([]);
  });

  test("is refused for a yielding act", () => {
    const act = testActs().run("end", (act) => act);
    expect(() => blocking(act, () => "no")).toThrow("yields");
  });
});

describe("performed", () => {
  test("goes to the executor the table gives to the act", async () => {
    const yielding = testActs().run("end", (act) => act);
    const blocked = testActs().run("history", (act) => act);
    expect(await performed(yielding, (attempt) => attempt.wait)).toBe(TRY_WAIT);
    expect(await performed(blocked, (attempt) => attempt.wait)).toBe(ACT_WAITS.history.wait);
  });
});
