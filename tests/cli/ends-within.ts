/**
 * A program that may last no longer than a bound once its status is given, for `end-with.test.ts`: `idle` has nothing
 * more to do and a bound no test waits for, `held` never ends by itself and has no time left.
 */
import { endWithin, setExitStatus } from "../../src/cli/end-with.ts";
import { Exit } from "../../src/domain/exits.ts";

const NEVER = 3_600_000;
const held = process.argv[2] === "held";

void endWithin(held ? 0 : NEVER);
if (held) setInterval(() => {}, NEVER);
// Later than the bound of `held`, which counts from here only.
await Bun.sleep(100);
setExitStatus(Exit.run.exit("tooLong"));
