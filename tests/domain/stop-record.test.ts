import { expect, test } from "bun:test";
import { Roster } from "../../src/domain/processes.ts";
import { merged, StopLog } from "../../src/domain/stop-record.ts";

const [one, two] = [
  { pid: 1, born: "boot:1" },
  { pid: 2, born: "boot:2" },
];
const at = (ms: number) => ({ wall: ms, awake: ms });
const STORED = { asked: at(1), killDue: at(2), found: [one] };

test("a stop that nothing wrote yet is written as it is told", () => {
  expect(merged(undefined, STORED)).toEqual(STORED);
});

test("the first ask and the first KILL step stay, and what each look found is added", () => {
  expect(merged(STORED, { asked: at(3), killDue: at(4), found: [two, one] })).toEqual({
    asked: at(1),
    killDue: at(2),
    found: [one, two],
  });
  expect(merged({ ...STORED, killDue: null }, { ...STORED, killDue: at(4) })?.killDue).toEqual(
    at(4),
  );
});

test("news that changes nothing gives nothing to write", () => {
  expect(merged(STORED, { asked: at(3), killDue: at(4), found: [one] })).toBeUndefined();
  expect(merged(STORED, { asked: at(3), killDue: null, found: [] })).toBeUndefined();
});

test("a record that refused a write is told again, and one that took it is not", () => {
  let told = 0;
  const log = new StopLog({ keep: () => ++told > 1 }, new Roster([one]));
  const stop = { asked: at(1), killDue: null };
  log.keep(stop);
  log.keep(stop);
  log.keep(stop);
  expect(told).toBe(2);
});
