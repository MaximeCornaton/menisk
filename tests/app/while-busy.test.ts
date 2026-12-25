import { describe, expect, test } from "bun:test";
import { NoAnswer, Unsupported } from "../../src/adapters/no-answer.ts";
import { blocking, performed, whileBusy } from "../../src/app/while-busy.ts";
import {
  ACT_WAITS,
  type ActTable,
  type Attempt,
  LockBusy,
  TRY_WAIT,
} from "../../src/domain/acts.ts";
import { HOUR } from "../../src/domain/units.ts";
import { testActs, testClock } from "../support.ts";

/** What the lock of a test costs when it fails: less than the wait it was granted, which is what is charged. */
const PER_TRY = 1_000;
/** A budget for the end of a run in a test: three tries, each charged the `TRY_WAIT` it was granted. */
const SHORT = 3 * TRY_WAIT;

/** The table of the program, with the end of a run at three tries. */
const SHORT_TABLE: ActTable = { ...ACT_WAITS, end: { ...ACT_WAITS.end, wait: SHORT } };

/** A lock that is busy after `PER_TRY` of waiting, as the attempt of an act sees it. */
function busyLock(attempt: Attempt, machine: { run(ms: number): void }) {
  attempt.acquire(() => {
    machine.run(PER_TRY);
    throw new LockBusy("busy");
  });
}

/** A lock refused at once. */
const refused = (attempt: Attempt) =>
  attempt.acquire(() => {
    throw new LockBusy("busy");
  });

/** A lock taken at once. */
const taken = (attempt: Attempt) => attempt.acquire(() => undefined);

describe("whileBusy, the executor of a yielding act", () => {
  test("a write that finds the lock held is done again until it works, and its act served", async () => {
    const act = testActs().run("end", (act) => act);
    let tries = 0;
    const done = await whileBusy(act, (attempt) => {
      if (++tries < 4) refused(attempt);
      taken(attempt);
      return "done";
    });
    expect({ done, tries, outcome: act.outcome() }).toEqual({
      done: "done",
      tries: 4,
      outcome: "served",
    });
  });

  test("a lock that stays held is given up when the lock time of the act is spent, with the error", async () => {
    const machine = testClock();
    const act = testActs({ table: SHORT_TABLE, clock: machine }).run("end", (act) => act);
    let tries = 0;
    await expect(
      whileBusy(act, (attempt) => {
        tries += 1;
        busyLock(attempt, machine);
      }),
    ).rejects.toBeInstanceOf(LockBusy);
    expect({ tries, outcome: act.outcome() }).toEqual({
      tries: SHORT / TRY_WAIT,
      outcome: "gave-up",
    });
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
          throw new LockBusy("busy");
        });
      }),
    ).rejects.toBeInstanceOf(LockBusy);
    expect(tries).toBe(1);
  });

  test("any other failure of the work is not waited for, and the act met no lock", async () => {
    for (const error of [new Unsupported("no"), new NoAnswer("no"), new Error("no")]) {
      const act = testActs().run("end", (act) => act);
      let tries = 0;
      await expect(
        whileBusy(act, () => {
          tries++;
          throw error;
        }),
      ).rejects.toBe(error);
      expect({ tries, outcome: act.outcome() }).toEqual({ tries: 1, outcome: undefined });
    }
  });

  // Read as the refusal of the try before it, a failure that charges nothing would be tried for ever.
  test("a try that fails before its lock is not the refusal of the try before it", async () => {
    const act = testActs().run("end", (act) => act);
    let tries = 0;
    await expect(
      whileBusy(act, (attempt) => {
        tries += 1;
        if (tries === 1) refused(attempt);
        if (tries === 2) throw new Error("before its lock");
        return "tried again";
      }),
    ).rejects.toThrow("before its lock");
    expect(tries).toBe(2);
  });

  test("a lock that was taken after a refused one, in one try, is not waited for again", async () => {
    const act = testActs().run("end", (act) => act);
    let tries = 0;
    await expect(
      whileBusy(act, (attempt) => {
        tries += 1;
        expect(() => refused(attempt)).toThrow(LockBusy);
        taken(attempt);
        if (tries === 1) throw new Error("of the work");
        return "tried again";
      }),
    ).rejects.toThrow("of the work");
    expect(tries).toBe(1);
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
      ).rejects.toBeInstanceOf(LockBusy);
      expect(tries).toBe(SHORT / TRY_WAIT);
    }
  });
});

describe("blocking, the executor of a blocking act", () => {
  test("is one try that waits for the whole budget", () => {
    const act = testActs().run("history", (act) => act);
    const waits: number[] = [];
    const done = blocking(act, (attempt) => {
      waits.push(attempt.wait);
      taken(attempt);
      return "done";
    });
    expect({ done, waits, outcome: act.outcome() }).toEqual({
      done: "done",
      waits: [ACT_WAITS.history.wait],
      outcome: "served",
    });
  });

  test("a held lock is told as it is, and the act gave up", () => {
    const act = testActs().run("history", (act) => act);
    expect(() => blocking(act, refused)).toThrow(LockBusy);
    expect(act.outcome()).toBe("gave-up");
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
