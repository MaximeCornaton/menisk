import { expect, test } from "bun:test";
import { pressureOfRoom, worstOf } from "../../src/domain/room.ts";

test("a room is short under a tenth left and full under a twentieth", () => {
  expect(pressureOfRoom({ size: 100, left: 10 })).toBe("normal");
  expect(pressureOfRoom({ size: 100, left: 9.9 })).toBe("warning");
  expect(pressureOfRoom({ size: 100, left: 5 })).toBe("warning");
  expect(pressureOfRoom({ size: 100, left: 4.9 })).toBe("critical");
});

test("the worst level wins, and nothing told is calm", () => {
  expect(worstOf(["normal", "warning", "normal"])).toBe("warning");
  expect(worstOf(["warning", "critical"])).toBe("critical");
  expect(worstOf([])).toBe("normal");
});
