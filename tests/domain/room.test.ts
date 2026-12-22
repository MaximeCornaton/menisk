import { expect, test } from "bun:test";
import { pressureOfRoom, pressureOfRooms } from "../../src/domain/room.ts";

test("a room is short under a tenth left and full under a twentieth", () => {
  expect(pressureOfRoom({ size: 100, left: 10 })).toBe("normal");
  expect(pressureOfRoom({ size: 100, left: 9.9 })).toBe("warning");
  expect(pressureOfRoom({ size: 100, left: 5 })).toBe("warning");
  expect(pressureOfRoom({ size: 100, left: 4.9 })).toBe("critical");
});

test("the worst level wins, and nothing told is calm", () => {
  expect(pressureOfRooms(["normal", "warning", "normal"], [])).toBe("warning");
  expect(pressureOfRooms(["warning", "critical"], [])).toBe("critical");
  expect(pressureOfRooms([], [])).toBe("normal");
});

test("the rooms and the levels told are judged as one: the worst wins", () => {
  const room = (left: number) => ({ size: 100, left });
  expect(pressureOfRooms([], [room(50), room(30)])).toBe("normal");
  expect(pressureOfRooms([], [room(50), room(9)])).toBe("warning");
  expect(pressureOfRooms(["normal"], [room(4)])).toBe("critical");
  expect(pressureOfRooms(["critical"], [room(50)])).toBe("critical");
  expect(pressureOfRooms(["warning"], [])).toBe("warning");
});

test("a room that has no size is a memory that was not told, never a calm one", () => {
  expect(
    pressureOfRooms(
      [],
      [
        { size: 100, left: 50 },
        { size: 0, left: 0 },
      ],
    ),
  ).toBeUndefined();
  expect(pressureOfRooms(["critical"], [{ size: Number.NaN, left: 1 }])).toBeUndefined();
});
