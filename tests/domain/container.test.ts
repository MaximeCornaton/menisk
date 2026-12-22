import { expect, test } from "bun:test";
import { sessionLedBy } from "../../src/domain/container.ts";

test("the session that a command leads is named by its pid and its start", () => {
  expect(sessionLedBy({ pid: 7, born: "boot:100" })).toEqual({
    kind: "session",
    id: 7,
    born: "boot:100",
  });
});
