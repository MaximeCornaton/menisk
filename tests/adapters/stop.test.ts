import { expect, test } from "bun:test";
import { climb, FORCE_LANDS_WITHIN, stepOnce } from "../../src/adapters/stop.ts";
import type { Stamp } from "../../src/domain/awake.ts";
import type { StopStep, StopSteps } from "../../src/domain/end-of-place.ts";
import type { StopState } from "../../src/domain/stop-record.ts";
import { HOUR } from "../../src/domain/units.ts";
import { type TestClock, testClock } from "../support.ts";

const GRACE = 1_000;
/** What one look of a test lets the machine run. */
const PER_LOOK = 250;

/**
 * What a stop does of a job that never ends: the first look is the ask, each look after runs `PER_LOOK` of the grace,
 * then of the wait of the force, and each look of that wait forces what it finds.
 */
const FORCES = FORCE_LANDS_WITHIN / PER_LOOK;
const STUBBORN = { asked: 1, forced: FORCES, looks: 1 + GRACE / PER_LOOK + FORCES };

/** The stop as a look keeps it, for one that found nothing. */
const kept = <At extends Stamp>(stop: StopSteps<At>): StopState<At> => ({ ...stop, found: [] });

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
        return { held: [1], listed: true };
      },
      ask() {
        seen.asked += 1;
      },
      force() {
        seen.forced += 1;
      },
      keep: kept,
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
    expect(seen).toMatchObject(STUBBORN);
  }
});

test("a stop under a lost awake clock waits the grace of its own time, not of the calendar", async () => {
  const machine = testClock();
  machine.lose();
  const { seen, steps } = stubborn(machine, (one) => one.setCalendar(HOUR));
  await climb(steps, GRACE, machine);
  expect(seen).toMatchObject(STUBBORN);
});

test("what ends before the grace is not forced", async () => {
  const machine = testClock();
  let held = [1];
  const forced: number[][] = [];
  await climb(
    {
      look: () => ({ held, listed: true }),
      ask: () => {
        held = [];
      },
      force: (left) => forced.push([...left]),
      keep: kept,
    },
    GRACE,
    machine,
  );
  expect(forced).toEqual([]);
});

test("a stop is over once what it forced is gone, and forces what a later look finds", async () => {
  const machine = testClock();
  // The KILL of the first lands late, and a process it started just before is found meanwhile.
  const looks = [[1], [1], [1, 2], [2], []];
  let at = 0;
  const forced: number[][] = [];
  await climb(
    {
      look: () => ({ held: looks[Math.min(at++, looks.length - 1)] ?? [], listed: true }),
      ask: () => {},
      force: (held) => forced.push([...held]),
      keep: kept,
    },
    0,
    machine,
  );
  expect(forced).toEqual([[1], [1, 2], [2]]);
  expect(at).toBe(looks.length);
});

test("a stop keeps what it has done after each look and before the signal made from it", async () => {
  const machine = testClock();
  const acts: (string | StopSteps)[] = [];
  let held = [1];
  await climb(
    {
      look: () => {
        acts.push("look");
        return { held, listed: true };
      },
      keep: <At extends Stamp>(stop: StopSteps<At>) => {
        acts.push(stop);
        return kept(stop);
      },
      ask: () => acts.push("ask"),
      force: () => {
        acts.push("force");
        held = [];
      },
    },
    0,
    machine,
  );
  const asked = expect.anything();
  const unforced = { asked, killDue: null };
  const forced = { asked, killDue: expect.anything() };
  expect(acts).toEqual([
    ...["look", unforced, "ask"],
    // The first look of the force, the force written before it is given, then the look that finds nothing.
    ...["look", forced, "force"],
    ...["look", forced],
  ]);
});

test("a stop that its TERM ends says no KILL was due: it returns at the look that finds nothing", async () => {
  const machine = testClock();
  const acts: (string | StopSteps)[] = [];
  let held = [1];
  const left = await climb(
    {
      look: () => ({ held, listed: true }),
      keep: <At extends Stamp>(stop: StopSteps<At>) => {
        acts.push(stop);
        return kept(stop);
      },
      ask: () => {
        acts.push("ask");
        held = [];
      },
      force: () => acts.push("force"),
    },
    GRACE,
    machine,
  );
  const unforced = { asked: expect.anything(), killDue: null };
  expect([acts, left]).toEqual([[unforced, "ask", unforced], undefined]);
});

test("what a stop is not to wait for is not forced, and does not hold it", async () => {
  const machine = testClock();
  let forced = 0;
  const left = await climb(
    {
      look: () => ({ held: [1], listed: true }),
      keep: kept,
      ask: () => {},
      force: () => {
        forced += 1;
      },
      left: () => false,
    },
    GRACE,
    machine,
  );
  expect([forced, left]).toEqual([0, undefined]);
});

test("a stop says that something was still there when the wait of its force was over", async () => {
  const machine = testClock();
  const { steps } = stubborn(machine, () => {});
  expect(await climb(steps, GRACE, machine)).toMatchObject({ killDue: expect.anything() });
});

test("a look that could not list the processes never says that nothing is left", async () => {
  const machine = testClock();
  let forced = 0;
  const left = await climb(
    {
      look: () => {
        machine.run(PER_LOOK);
        return { held: [], listed: false };
      },
      ask: () => {},
      force: () => {
        forced += 1;
      },
      keep: kept,
    },
    GRACE,
    machine,
  );
  expect([forced, left]).toEqual([FORCES, expect.anything()]);
});

test("one step looks and writes down, signals that look only when told, and nothing when nothing is left", () => {
  const acts: (string | number[])[] = [];
  const steps = (held: number[]) => ({
    look: () => {
      acts.push("look");
      return { held, listed: true };
    },
    keep: <At extends Stamp>(stop: StopSteps<At>) => {
      acts.push("keep");
      return kept(stop);
    },
    ask: (asked: readonly number[]) => acts.push("ask", [...asked]),
    force: (forced: readonly number[]) => acts.push("force", [...forced]),
  });
  const order = (step: StopStep) => ({
    before: undefined,
    step,
    at: testClock(),
  });
  const { send } = stepOnce(steps([1]), order("term"));
  expect(acts).toEqual(["look", "keep"]);
  send();
  stepOnce(steps([2]), order("kill")).send();
  stepOnce(steps([]), order("kill")).send();
  expect(acts).toEqual(["look", "keep", "ask", [1], "look", "keep", "force", [2], "look", "keep"]);
});

test("a KILL step is written down when it is due, whatever its look could read: its last wait runs from there", () => {
  const machine = testClock();
  const before = { asked: machine.now(), killDue: null };
  const { stop } = stepOnce(
    {
      look: () => ({ held: [], listed: false }),
      ask: () => {},
      force: () => {},
      keep: kept,
    },
    { before, step: "kill", at: machine },
  );
  expect(stop.killDue).not.toBeNull();
});
