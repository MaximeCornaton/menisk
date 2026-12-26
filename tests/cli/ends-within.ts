/**
 * A program that may last no longer than a bound once its status is given, for `end-with.test.ts`: `idle` has nothing
 * more to do and a bound no test waits for, `held` never ends by itself. Its bound is over before its status is given,
 * and it says a word once half of it has passed since.
 */
import { writeSync } from "node:fs";
import { endWithin, setExitStatus } from "../../src/cli/end-with.ts";
import { Exit } from "../../src/domain/exits.ts";

const NEVER = 3_600_000;
const BEFORE_STATUS = 100;
const BOUND = BEFORE_STATUS / 2;
const held = process.argv[2] === "held";

void endWithin(held ? BOUND : NEVER);
if (held) setInterval(() => {}, NEVER);
await Bun.sleep(BEFORE_STATUS);
setExitStatus(Exit.run.exit("tooLong"));
if (held) setTimeout(() => writeSync(1, "half"), BOUND / 2);
