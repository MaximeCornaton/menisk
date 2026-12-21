import { expect, test } from "bun:test";
import { type Event, moved, type Phase } from "../../src/cli/terminal/phase.ts";

/** Plays events from the start, and gives the phase each one led to (undefined for one that did nothing). */
function play(...events: Event[]): (Phase | undefined)[] {
  let phase: Phase = "running";
  return events.map((event) => {
    const next = moved(phase, event);
    if (next) phase = next;
    return next;
  });
}

test("a pause is given back, then stopped, then resumed", () => {
  expect(play("pause", "handedBack", "resume")).toEqual(["suspending", "suspended", "running"]);
});

test("the first ending wins, and nothing follows it but its own close", () => {
  expect(play("finish", "finish", "pause", "resume", "handedBack", "closed")).toEqual([
    "ending",
    undefined,
    undefined,
    undefined,
    undefined,
    "over",
  ]);
});

test("a pause after the end began does nothing", () => {
  expect(moved("ending", "pause")).toBeUndefined();
  expect(moved("over", "pause")).toBeUndefined();
});

test("a resume while the terminal is still being given back does nothing", () => {
  expect(play("pause", "resume", "handedBack", "resume")).toEqual([
    "suspending",
    undefined,
    "suspended",
    "running",
  ]);
});

test("an ending comes from every phase that is not over", () => {
  for (const phase of ["running", "suspending", "suspended"] as const) {
    expect(moved(phase, "finish")).toBe("ending");
  }
  expect(moved("over", "finish")).toBeUndefined();
});
