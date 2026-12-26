import { expect, test } from "bun:test";
import { readerGone } from "../../src/adapters/reader-gone.ts";

test.each([
  ["EPIPE", true],
  ["ECONNRESET", true],
  ["ENOTCONN", true],
  // A disk that fails says it too: what was not written there is told.
  ["EIO", false],
  ["ENOSPC", false],
])("a write that fails by %s: its reader has gone, %s", (code, gone) => {
  expect(readerGone(Object.assign(new Error("write"), { code }))).toBe(gone);
});
