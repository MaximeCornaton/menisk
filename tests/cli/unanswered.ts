import { spyOn } from "bun:test";
import { writeFileSync } from "node:fs";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import * as queueStatus from "../../src/app/queue-status.ts";
import { PATIENCE } from "../../src/cli/status.ts";
import { ANSWERED_AGAIN } from "./unanswered-mark.ts";

/**
 * Loaded before `status --live` (`--preload`): of the readings after the first, a run gets no answer that is one short
 * of the patience of the screen, then one is answered, then a single one is not: counted together, they would end the
 * screen. They are counted here, so a busy machine changes nothing to how many follow each other.
 */
const file = process.env[ANSWERED_AGAIN];
if (file === undefined) throw new Error(`${ANSWERED_AGAIN} names no file`);
const LONGEST = "n".repeat(PATIENCE - 1);
/** Each reading in turn, `y` for one that is answered; all those after these are. */
const READINGS = `y${LONGEST}yny`;

let made = 0;
const { seenView } = queueStatus;
spyOn(queueStatus, "seenView").mockImplementation((...given) => {
  const reading = made++;
  if (READINGS[reading] === "n") throw new NoAnswer("left unanswered by the test");
  const view = seenView(...given);
  if (reading === READINGS.length - 1) writeFileSync(file, "");
  return view;
});
