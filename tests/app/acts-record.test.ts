import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Place } from "../../src/adapters/connections.ts";
import { blocking, whileBusy } from "../../src/app/while-busy.ts";
import {
  ACT_WAITS,
  type ActTable,
  type Attempt,
  LockBusy,
  TRY_WAIT,
} from "../../src/domain/acts.ts";
import { DAY } from "../../src/domain/units.ts";
import {
  dayOf,
  FLUSH_EVERY,
  type HistogramLine,
  type WaitRecord,
} from "../../src/domain/wait-record.ts";
import { simulatedProcess, testActs, testClock } from "../support.ts";

/** A record that keeps what it was given, one list for each call. */
function kept() {
  const writes: HistogramLine[][] = [];
  const record: WaitRecord = {
    add(lines) {
      writes.push([...lines]);
    },
  };
  return { writes, record, lines: () => writes.flat() };
}

/** The end of a run with one try, so that a busy queue is given up at once. */
const TABLE: ActTable = { ...ACT_WAITS, end: { ...ACT_WAITS.end, wait: TRY_WAIT } };

function harness(table: ActTable = TABLE) {
  const clock = testClock();
  const written = kept();
  const acts = testActs({ table, clock, record: written.record });
  /** A work that takes the lock in `ms`. */
  const served = (ms: number) => (attempt: Attempt) => attempt.acquire(() => clock.run(ms));
  const busy = (attempt: Attempt) =>
    attempt.acquire(() => {
      clock.run(attempt.wait);
      throw new LockBusy("busy");
    });
  return { clock, acts, served, busy, ...written };
}

const only = (lines: HistogramLine[]) =>
  lines.map(({ act, served, gaveUp }) => ({ act, served, gaveUp }));

/** A database of one table, made where it lies. */
const PLACE: Place = {
  noun: "the queue",
  mode: "write",
  busy: "none",
  create: true,
  schema: { create: ["create table if not exists one (id integer)"], steps: [] },
};

describe("what an act counts", () => {
  test("a refusal swallowed after a served write still counts as given up", async () => {
    const { acts, served, busy, lines } = harness();
    await acts.run("end", async (act) => {
      await whileBusy(act, served(3));
      await whileBusy(act, busy).catch(() => undefined);
    });
    acts.flush();
    expect(only(lines())).toEqual([{ act: "end", served: {}, gaveUp: 1 }]);
  });

  test("a blocking act that gave up counts it, though its flow threw", () => {
    const { acts, busy, lines } = harness();
    expect(() => acts.run("status", (act) => blocking(act, busy))).toThrow(LockBusy);
    acts.flush();
    expect(only(lines())).toEqual([{ act: "status", served: {}, gaveUp: 1 }]);
  });

  test("an asynchronous flow that fails is counted, and its error is the caller's", async () => {
    const { acts, busy, lines } = harness();
    await expect(acts.run("end", (act) => whileBusy(act, busy))).rejects.toThrow(LockBusy);
    acts.flush();
    expect(only(lines())).toEqual([{ act: "end", served: {}, gaveUp: 1 }]);
  });

  test("a look that swallowed its give-up counts it", () => {
    const { acts, busy, lines } = harness();
    acts.run("live", (act) => {
      try {
        blocking(act, busy);
      } catch {}
    });
    acts.flush();
    expect(only(lines())).toEqual([{ act: "live", served: {}, gaveUp: 1 }]);
  });

  test("a flow that failed before any call counts nothing", () => {
    const { acts, writes } = harness();
    expect(() =>
      acts.run("status", () => {
        throw new Error("no queue");
      }),
    ).toThrow("no queue");
    acts.flush();
    expect(writes).toEqual([]);
  });

  test("an act that took its lock and whose work then failed was served", () => {
    const { acts, served, lines } = harness();
    expect(() =>
      acts.run("status", (act) =>
        blocking(act, (attempt) => {
          served(3)(attempt);
          throw new Error("of the work");
        }),
      ),
    ).toThrow("of the work");
    acts.flush();
    expect(only(lines())).toEqual([{ act: "status", served: { 5: 1 }, gaveUp: 0 }]);
  });

  test("the empty queue in memory has no lock: nothing is charged and the act is not counted", () => {
    const { acts, writes } = harness();
    const connection = simulatedProcess().open(":memory:", PLACE);
    const waited = acts.run("status", (act) => {
      blocking(act, (attempt) => connection.write(attempt, () => undefined));
      return act.waited();
    });
    acts.flush();
    expect({ waited, writes }).toEqual({ waited: 0, writes: [] });
  });

  test("every act is counted, a 3 ms one too, and the hook never", () => {
    const { acts, served, lines } = harness();
    acts.run("runPoll", (act) => blocking(act, served(3)));
    acts.run("hook", (act) => blocking(act, served(3)));
    acts.flush();
    expect(only(lines())).toEqual([{ act: "runPoll", served: { 5: 1 }, gaveUp: 0 }]);
  });

  test("two days are two lines, and so are two budgets on one day", () => {
    const table: ActTable = { ...ACT_WAITS };
    const { acts, clock, served, lines } = harness(table);
    const today = dayOf(clock.now().wall);
    acts.run("runPoll", (act) => blocking(act, served(1)));
    table.runPoll = { ...ACT_WAITS.runPoll, wait: 500 };
    acts.run("runPoll", (act) => blocking(act, served(1)));
    clock.setCalendar(DAY);
    acts.run("runPoll", (act) => blocking(act, served(1)));
    acts.flush();
    expect(lines().map(({ day, budget }) => [day, budget])).toEqual([
      [today, 10_000],
      [today, 500],
      [today + 1, 500],
    ]);
  });
});

describe("when it is written", () => {
  test("a calendar that jumps does not make it write: FLUSH_EVERY is time of the machine", () => {
    const { acts, clock, served, writes } = harness();
    const poll = () => acts.run("runPoll", (act) => blocking(act, served(0)));
    poll();
    clock.setCalendar(2 * FLUSH_EVERY);
    poll();
    expect(writes).toEqual([]);
  });

  test("nothing is called for nothing", () => {
    const { acts, writes } = harness();
    acts.flush();
    expect(writes).toEqual([]);
  });

  test("a process of nine minutes writes only when it ends", () => {
    const { acts, clock, served, writes } = harness();
    acts.run("runPoll", (act) => blocking(act, served(1)));
    clock.run(9 * 60_000);
    acts.run("runPoll", (act) => blocking(act, served(1)));
    expect(writes).toEqual([]);
    acts.flush();
    expect(writes).toHaveLength(1);
  });

  test("an act that ends FLUSH_EVERY after the last write writes, one just before does not", () => {
    const { acts, clock, served, writes } = harness();
    const poll = () => acts.run("runPoll", (act) => blocking(act, served(0)));
    poll();
    clock.run(FLUSH_EVERY - 1);
    poll();
    expect(writes).toEqual([]);
    clock.run(1);
    poll();
    expect(writes).toHaveLength(1);
    expect(writes[0]?.[0]?.served).toEqual({ 1: 3 });
    clock.run(FLUSH_EVERY - 1);
    poll();
    expect(writes).toHaveLength(1);
    acts.flush();
    expect(writes[1]?.[0]?.served).toEqual({ 1: 1 });
  });
});

describe("the record never changes an act", () => {
  test("a clock that fails at the end of an act changes neither its value nor its error", () => {
    const clock = testClock();
    let broken = false;
    const acts = testActs({
      clock: {
        now() {
          if (broken) throw new Error("no clock");
          return clock.now();
        },
      },
      record: kept().record,
    });
    const then = <T>(give: () => T) =>
      acts.run("runPoll", (act) => {
        blocking(act, (attempt) => attempt.acquire(() => undefined));
        broken = true;
        return give();
      });
    expect(then(() => "value")).toBe("value");
    broken = false;
    expect(() =>
      then(() => {
        throw new Error("the flow's own");
      }),
    ).toThrow("the flow's own");
  });

  test("a record that throws changes nothing", () => {
    const clock = testClock();
    const acts = testActs({
      clock,
      record: {
        add() {
          throw new Error("no disk");
        },
      },
    });
    const poll = () =>
      acts.run("runPoll", (act) => blocking(act, (attempt) => attempt.acquire(() => 1)));
    poll();
    clock.run(FLUSH_EVERY);
    expect(poll).not.toThrow();
    expect(() => acts.flush()).not.toThrow();
  });

  test("is never written while a transaction of an act is open", () => {
    const clock = testClock();
    const folder = mkdtempSync(join(tmpdir(), "menisk-open-"));
    const connection = simulatedProcess().open(join(folder, "one.db"), PLACE);
    const open: boolean[] = [];
    const acts = testActs({
      clock,
      record: {
        add() {
          // A transaction of an act in progress makes another one fail.
          try {
            connection.write(
              testActs().run("hook", (act) => act.attempt()),
              () => undefined,
            );
            open.push(false);
          } catch {
            open.push(true);
          }
        },
      },
    });
    const poll = () =>
      acts.run("runPoll", (act) =>
        blocking(act, (attempt) => connection.write(attempt, () => undefined)),
      );
    poll();
    clock.run(FLUSH_EVERY);
    poll();
    connection.close();
    rmSync(folder, { recursive: true });
    expect(open).toEqual([false]);
  });
});
