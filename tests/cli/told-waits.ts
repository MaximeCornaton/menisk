import { spyOn } from "bun:test";
import { appendFileSync } from "node:fs";
import { OpenDatabase } from "../../src/adapters/open-database.ts";
import * as timing from "../../src/adapters/within.ts";
import { WAITS_TOLD, type Wait } from "./told-waits-mark.ts";

/**
 * Loaded before a program (`--preload`): each wait it asks for is written, one a line, in the file that `WAITS_TOLD`
 * names, and then waited as ever. A test then knows how long the program was ready to wait, however long it took.
 */
const file = process.env[WAITS_TOLD];
if (file === undefined) throw new Error(`${WAITS_TOLD} names no file`);
const tell = (wait: Wait, milliseconds: number) =>
  appendFileSync(file, `${wait} ${milliseconds}\n`);

const { waitUpTo } = OpenDatabase.prototype;
spyOn(OpenDatabase.prototype, "waitUpTo").mockImplementation(function (
  this: OpenDatabase,
  milliseconds,
) {
  tell("lock", milliseconds);
  waitUpTo.call(this, milliseconds);
});
const { within } = timing;
spyOn(timing, "within").mockImplementation((milliseconds, promise, at) => {
  tell("within", milliseconds);
  return within(milliseconds, promise, at);
});
