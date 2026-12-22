import { expect, test } from "bun:test";
import { climb } from "../../src/adapters/stop.ts";
import { type TestClock, testClock } from "../support.ts";

const HOUR = 3_600_000;
const GRACE = 1_000;
/** What one look of a test lets the machine run. */
const PER_LOOK = 250;

/** A stop of a job that never ends by itself: every look finds it held and lets the machine run `PER_LOOK`. */
function stubborn(machine: TestClock, between: (machine: TestClock) => void) {
  const seen = { asked: 0, forced: 0, looks: 0 };
  return {
    seen,
    steps: {
      look() {
        seen.looks += 1;
        machine.run(PER_LOOK);
        between(machine);
        return [1];
      },
      ask() {
        seen.asked += 1;
      },
      force() {
        seen.forced += 1;
      },
    },
  };
}

test("a stop forces what is held once the grace is run, however the calendar moved meanwhile", async () => {
  const moves = [
    (machine: TestClock) => machine.setCalendar(HOUR),
    (machine: TestClock) => machine.setCalendar(-HOUR),
    (machine: TestClock) => machine.sleep(HOUR),
  ];
  for (const between of moves) {
    const machine = testClock();
    const { seen, steps } = stubborn(machine, between);
    await climb(steps, GRACE, machine);
    expect(seen).toMatchObject({ asked: 1, forced: 1 });
    // The first look is the ask; each look after runs `PER_LOOK` of the grace.
    expect(seen.looks).toBe(GRACE / PER_LOOK + 2);
  }
});

test("a stop under a lost awake clock waits the grace of its own time, not of the calendar", async () => {
  const machine = testClock();
  machine.lose();
  const { seen, steps } = stubborn(machine, (one) => one.setCalendar(HOUR));
  await climb(steps, GRACE, machine);
  expect(seen).toMatchObject({ asked: 1, forced: 1 });
  expect(seen.looks).toBe(GRACE / PER_LOOK + 2);
});

test("what ends before the grace is not forced", async () => {
  const machine = testClock();
  let held = [1];
  const forced: number[][] = [];
  await climb(
    {
      look: () => held,
      ask: () => {
        held = [];
      },
      force: (left) => forced.push([...left]),
    },
    GRACE,
    machine,
  );
  expect(forced).toEqual([[]]);
});
