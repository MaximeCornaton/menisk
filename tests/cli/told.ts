import { spyOn } from "bun:test";
import { appendFileSync } from "node:fs";
import { OpenDatabase } from "../../src/adapters/open-database.ts";
import * as timing from "../../src/adapters/within.ts";
import * as watching from "../../src/domain/memory-watch.ts";
import { TOLD, type Told } from "./told-mark.ts";

/**
 * Loaded before a program (`--preload`): each wait it asks for, and each look it takes at the memory of its command,
 * is written, one a line, in the file that `TOLD` names, and then done as ever. A test then knows how long the program
 * was ready to wait, however long it took, and when it has seen what its command holds.
 */
const file = process.env[TOLD];
if (file === undefined) throw new Error(`${TOLD} names no file`);
const tell = (what: Told, figure: number) => appendFileSync(file, `${what} ${figure}\n`);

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
const { memoryWatch } = watching;
spyOn(watching, "memoryWatch").mockImplementation((options) => {
  const watch = memoryWatch(options);
  const sample = watch.sample.bind(watch);
  spyOn(watch, "sample").mockImplementation((memory, now) => {
    const runaway = sample(memory, now);
    // A look that could not read the memory saw nothing of it.
    if (memory) tell("look", memory.gb);
    return runaway;
  });
  return watch;
});
