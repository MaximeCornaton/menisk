import { spyOn } from "bun:test";
import { existsSync } from "node:fs";
import { clock } from "../../src/adapters/clock.ts";
import { CLOCK_RUNS_ONCE } from "./held-clock-mark.ts";

/**
 * Loaded before a program (`--preload`): no time passes on its clock until the file that `CLOCK_RUNS_ONCE` names is
 * there. A limit of time then ends when a test says, however long the machine took to set the job up.
 */
const file = process.env[CLOCK_RUNS_ONCE];
if (file === undefined) throw new Error(`${CLOCK_RUNS_ONCE} names no file`);
const read = clock.now.bind(clock);
const held = read();
spyOn(clock, "now").mockImplementation(() => (existsSync(file) ? read() : held));
