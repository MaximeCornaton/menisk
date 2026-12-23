import { expect, test } from "bun:test";
import { Busy, NoAnswer, Unsupported } from "../../src/adapters/no-answer.ts";
import { whileBusy } from "../../src/app/while-busy.ts";
import { CRITICAL_WAIT } from "../../src/domain/container.ts";
import { type TestClock, testClock } from "../support.ts";

const HOUR = 3_600_000;
/** What each try of a test lets the machine run. */
const PER_TRY = 10_000;

test("a write that finds the database busy is done again until it works", async () => {
  let tries = 0;
  const done = await whileBusy(() => {
    if (++tries < 4) throw new Busy("busy");
    return "done";
  }, 5_000);
  expect({ done, tries }).toEqual({ done: "done", tries: 4 });
});

test("a database that stays busy gives up after the wait, with the error", async () => {
  const before = Date.now();
  await expect(
    whileBusy(() => {
      throw new Busy("busy");
    }, 300),
  ).rejects.toBeInstanceOf(Busy);
  expect(Date.now() - before).toBeGreaterThanOrEqual(300);
});

test("any other error is not waited for", async () => {
  for (const error of [new Unsupported("no"), new NoAnswer("no"), new Error("no")]) {
    let tries = 0;
    await expect(
      whileBusy(() => {
        tries++;
        throw error;
      }, 5_000),
    ).rejects.toBe(error);
    expect(tries).toBe(1);
  }
});

/** A write that stays busy, and a machine that runs `PER_TRY` and then does what `between` says (a sleep, a calendar set) at each try. */
async function triesOf(between: (machine: TestClock) => void, lost: boolean) {
  const machine = testClock();
  if (lost) machine.lose();
  let tries = 0;
  await expect(
    whileBusy(
      () => {
        tries += 1;
        machine.run(PER_TRY);
        between(machine);
        throw new Busy("busy");
      },
      CRITICAL_WAIT,
      machine,
    ),
  ).rejects.toBeInstanceOf(Busy);
  return tries;
}

test("a database that stays busy is given up at the wait of awake time, whatever the calendar does", async () => {
  expect([
    await triesOf((machine) => machine.setCalendar(HOUR), false),
    await triesOf((machine) => machine.setCalendar(-HOUR), false),
    await triesOf((machine) => machine.sleep(HOUR), false),
  ]).toEqual([CRITICAL_WAIT / PER_TRY, CRITICAL_WAIT / PER_TRY, CRITICAL_WAIT / PER_TRY]);
});

test("and under a lost awake clock, at the wait of the time this process ran", async () => {
  expect([
    await triesOf((machine) => machine.setCalendar(HOUR), true),
    await triesOf((machine) => machine.setCalendar(-HOUR), true),
  ]).toEqual([CRITICAL_WAIT / PER_TRY, CRITICAL_WAIT / PER_TRY]);
});
