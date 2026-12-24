import { spyOn } from "bun:test";
import { existsSync } from "node:fs";
import { clock } from "../../src/adapters/clock.ts";

/**
 * Loaded before a program (`--preload`): no time passes on its clock until the file that this variable names is there.
 * A limit of time then ends when a test says, however long the machine took to set the job up.
 */
export const CLOCK_RUNS_ONCE = "MENISK_TEST_CLOCK_RUNS_ONCE";

const file = process.env[CLOCK_RUNS_ONCE];
if (file !== undefined) {
  const read = clock.now.bind(clock);
  const held = read();
  spyOn(clock, "now").mockImplementation(() => (existsSync(file) ? read() : held));
}
