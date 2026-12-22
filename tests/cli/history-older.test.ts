import { expect, test } from "bun:test";
import { historyDoc } from "../../src/cli/history.ts";
import type { Span } from "../../src/domain/awake.ts";
import { type Finished, summarize } from "../../src/domain/history.ts";
import { atTerminal, piped } from "../terminal.ts";

/** A span the awake clock measured: the calendar saw far more. */
const awake = (ms: number): Span => ({ wall: ms + 10_000_000, awake: ms });
/** A span of a row that has no awake time. */
const calendar = (ms: number): Span => ({ wall: ms, awake: null });

const row = (given: Partial<Finished> = {}): Finished => ({
  class: "tests",
  lane: "small",
  outcome: "passed",
  waited: awake(100),
  ran: awake(1000),
  peak: 0.4,
  estimate: 0.5,
  ...given,
});

test("rows whose times count the sleep are said, with the rows that have a partial awake time", () => {
  const day = summarize([
    row(),
    row({ waited: calendar(100), ran: calendar(4000) }),
    row({ ran: calendar(90_000) }),
  ]);
  expect(day.total).toMatchObject({ runs: 3, older: 2, ran: { median: 4000 } });
  expect(piped(historyDoc(day, 1))).toContain(
    "Rows whose times count the sleep of the machine: 2 ",
  );
});

test("a history with only awake times says nothing of rows that count the sleep", () => {
  expect(piped(historyDoc(summarize([row(), row()]), 1))).not.toContain("count the sleep");
});

test("the times of a history leave out the sleep of the machine, and say so", () => {
  expect(atTerminal(historyDoc(summarize([row()]), 1), { columns: 100, plain: true })).toContain(
    "leave out the sleep of the machine",
  );
});
