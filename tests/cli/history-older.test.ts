import { expect, test } from "bun:test";
import { historyDoc } from "../../src/cli/history.ts";
import { type Finished, summarize } from "../../src/domain/history.ts";
import { atTerminal, piped } from "../terminal.ts";

const row = (given: Partial<Finished> = {}): Finished => ({
  class: "tests",
  lane: "small",
  outcome: "passed",
  waited: 100,
  ran: 1000,
  peak: 0.4,
  estimate: 0.5,
  ...given,
});

test("rows an older menisk wrote are counted and said, not timed", () => {
  const day = summarize([
    row(),
    row({ waited: null, ran: null }),
    row({ waited: null, ran: 90_000 }),
  ]);
  expect(day.total).toMatchObject({ runs: 3, older: 2, ran: { median: 1000 } });
  expect(piped(historyDoc(day, 1))).toContain(
    "2 older rows were measured with the sleep of the machine: they are in the counts, not in the times.",
  );
});

test("a history with only awake times says nothing of older rows", () => {
  expect(piped(historyDoc(summarize([row(), row()]), 1))).not.toContain("older rows");
});

test("the times of a history leave out the sleep of the machine, and say so", () => {
  expect(atTerminal(historyDoc(summarize([row()]), 1), { columns: 100, plain: true })).toContain(
    "leave out the sleep of the machine",
  );
});
