import { describe, expect, test } from "bun:test";
import {
  ACT_WAITS,
  type Acts,
  outcomeOf,
  type RecordedLike,
  type RecordedName,
  TRY_WAIT,
} from "../../src/domain/acts.ts";
import { testActs, testClock } from "../support.ts";

/** What the two waits that `end` replaced added up to: a `record` that waited 60 s and a `remember` that waited 10 s. */
const END_WAITS_BEFORE = 60_000 + 10_000;
const ACT_NAMES = [
  "runPoll",
  "start",
  "track",
  "end",
  "pass",
  "status",
  "live",
  "usage",
  "usageReport",
  "hook",
  "history",
  "explain",
];

describe("the table of waits", () => {
  test("holds exactly the acts of the program, each with an executor and a whole, positive wait", () => {
    expect(Object.keys(ACT_WAITS).sort()).toEqual([...ACT_NAMES].sort());
    for (const { executor, wait } of Object.values(ACT_WAITS)) {
      expect(["blocking", "yielding"]).toContain(executor);
      expect(Number.isInteger(wait) && wait > 0).toBe(true);
    }
  });

  // The hook is on the way of every command, so it waits least; the screen asks again a second later, a person
  // who looks at the history may wait longer.
  test("the hook waits less than the live screen, which waits no more than a person who asks", () => {
    expect(ACT_WAITS.hook.wait).toBeLessThan(ACT_WAITS.live.wait);
    expect(ACT_WAITS.live.wait).toBeLessThanOrEqual(ACT_WAITS.history.wait);
  });

  // The record counts every act but those that say why not.
  test("records every act but the hook and explain, which say why", () => {
    const unrecorded = Object.entries(ACT_WAITS).flatMap(([name, { recorded }]) =>
      recorded === true ? [] : [[name, recorded.not.trim().length > 0]],
    );
    expect(unrecorded).toEqual([
      ["hook", true],
      ["explain", true],
    ]);
  });

  // Checked by the type checker: the two constants are wrong as written if the types let a wrong pair through.
  test("acts made for one that is not recorded cannot go where recorded acts run", () => {
    const given: Acts<RecordedLike<"hook">> extends Acts<RecordedName> ? true : false = false;
    const runnable: "runPoll" extends RecordedLike<"explain"> ? true : false = false;
    const recorded: "live" extends RecordedLike<"status"> ? true : false = true;
    expect([given, runnable, recorded]).toEqual([false, false, true]);
  });

  test("an act that gave up outweighs one served, and no call is no outcome", () => {
    expect(outcomeOf(["served", "gave-up"])).toBe("gave-up");
    expect(outcomeOf(["gave-up", "served"])).toBe("gave-up");
    expect(outcomeOf(["served", "served"])).toBe("served");
    expect(outcomeOf([])).toBeUndefined();
  });

  // Unit A changes no wait: a change of this value is a decision with its own reason, never an accident.
  test("`end` waits no longer than the two waits it replaced, the sum of their budgets", () => {
    expect(ACT_WAITS.end.wait).toBeLessThanOrEqual(END_WAITS_BEFORE);
  });

  test("a try of a yielding act is never longer than its act", () => {
    for (const { executor, wait } of Object.values(ACT_WAITS)) {
      if (executor === "yielding") expect(wait).toBeGreaterThanOrEqual(TRY_WAIT);
    }
  });
});

describe("an act", () => {
  const spend = (machine: ReturnType<typeof testClock>, ms: number) => () => machine.run(ms);

  test("a blocking act has one attempt that waits for all its budget, and no try", () => {
    const acts = testActs();
    acts.run("history", (act) => {
      expect(act.attempt().wait).toBe(ACT_WAITS.history.wait);
      expect(() => act.nextTry()).toThrow("blocks");
    });
  });

  test("a yielding act has tries of at most `TRY_WAIT`, then of what is left, and no attempt", () => {
    const machine = testClock();
    const acts = testActs({ clock: machine });
    acts.run("start", (act) => {
      expect(() => act.attempt()).toThrow("yields");
      expect(act.nextTry().wait).toBe(TRY_WAIT);
      act.nextTry().acquire(spend(machine, ACT_WAITS.start.wait - TRY_WAIT / 2));
      expect(act.remaining()).toBe(TRY_WAIT / 2);
      expect(act.nextTry().wait).toBe(TRY_WAIT / 2);
    });
  });

  test("its wait is the time of its lock acquisitions and nothing else", () => {
    const machine = testClock();
    const acts = testActs({ clock: machine });
    acts.run("usage", (act) => {
      // Five seconds of flow outside the queue, and five more of work inside a transaction whose lock was free.
      machine.run(5_000);
      act.attempt().acquire(spend(machine, 3));
      machine.run(5_000);
      expect(act.waited()).toBe(3);
      expect(act.remaining()).toBe(ACT_WAITS.usage.wait - 3);
    });
  });

  test("what the work does between two acquisitions is not charged to the second", () => {
    const machine = testClock();
    const acts = testActs({ clock: machine });
    acts.run("usage", (act) => {
      act.attempt().acquire(spend(machine, 3));
      machine.run(5_000);
      act.attempt().acquire(spend(machine, 4));
      expect(act.waited()).toBe(7);
    });
  });

  test("a lock that failed at once is charged the wait it was granted, so a busy that costs nothing cannot be repeated for ever", () => {
    const machine = testClock();
    const acts = testActs({ clock: machine });
    acts.run("end", (act) => {
      const refused = () => {
        throw new Error("busy");
      };
      const first = act.nextTry();
      expect(() => first.acquire(refused)).toThrow("busy");
      expect(act.waited()).toBe(first.wait);
      // A refusal that took longer than its wait is charged what it took.
      const slow = act.nextTry();
      expect(() =>
        slow.acquire(() => {
          machine.run(slow.wait * 2);
          throw new Error("busy");
        }),
      ).toThrow("busy");
      expect(act.waited()).toBe(first.wait + slow.wait * 2);
    });
  });

  test("with nothing left an attempt still tries, once, without waiting", () => {
    const machine = testClock();
    const acts = testActs({ clock: machine });
    acts.run("hook", (act) => {
      act.attempt().acquire(spend(machine, ACT_WAITS.hook.wait + 10));
      expect(act.remaining()).toBe(0);
      expect(act.attempt().wait).toBe(0);
    });
    acts.run("track", (act) => {
      act.nextTry().acquire(spend(machine, ACT_WAITS.track.wait));
      expect(act.nextTry().wait).toBe(0);
    });
  });

  test("the executors' reports are kept in order, one for each call", () => {
    testActs().run("end", (act) => {
      act.report("served");
      act.report("gave-up");
      expect(act.reported()).toEqual(["served", "gave-up"]);
    });
  });
});

describe("the factory of acts", () => {
  test("gives each flow an act of its own, with the row of its name", () => {
    const acts = testActs();
    const seen = [
      acts.run("status", (act) => act),
      acts.run("status", (act) => act),
      acts.run("pass", (act) => act),
    ];
    expect(seen.map(({ name, executor }) => [name, executor])).toEqual([
      ["status", "blocking"],
      ["status", "blocking"],
      ["pass", "blocking"],
    ]);
    expect(new Set(seen).size).toBe(3);
  });

  test("a table given to it is the one it reads: a test shortens a wait in one place", () => {
    const table = { ...ACT_WAITS, status: { ...ACT_WAITS.status, wait: 7 } };
    const acts = testActs({ table, clock: testClock() });
    expect(acts.run("status", (act) => act.remaining())).toBe(7);
    expect(acts.run("history", (act) => act.remaining())).toBe(ACT_WAITS.history.wait);
  });
});
