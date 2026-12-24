import { expect, test } from "bun:test";
import { merged } from "../../src/domain/stop-record.ts";

const [one, two] = [
  { pid: 1, born: "boot:1" },
  { pid: 2, born: "boot:2" },
];
const at = (ms: number) => ({ wall: ms, awake: ms });
const STORED = { asked: at(1), forced: at(2), found: [one] };

test("a stop that nothing wrote yet is written as it is told", () => {
  expect(merged(undefined, STORED)).toEqual(STORED);
});

test("the first ask and the first force stay, and what each look found is added", () => {
  expect(merged(STORED, { asked: at(3), forced: at(4), found: [two, one] })).toEqual({
    asked: at(1),
    forced: at(2),
    found: [one, two],
  });
  expect(merged({ ...STORED, forced: null }, { ...STORED, forced: at(4) })?.forced).toEqual(at(4));
});

test("news that changes nothing gives nothing to write", () => {
  expect(merged(STORED, { asked: at(3), forced: at(4), found: [one] })).toBeUndefined();
  expect(merged(STORED, { asked: at(3), forced: null, found: [] })).toBeUndefined();
});
