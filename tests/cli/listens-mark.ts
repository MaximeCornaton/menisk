import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { ENDING_SIGNALS } from "../../src/domain/signals.ts";

/** The file to load before a program (`--preload`) that writes `listens <pid>` in $LOG once it hears every signal. */
export const LISTENS = join(import.meta.dir, "listens-mark.ts");

const log = process.env.LOG;
if (log)
  process.on("newListener", (name) => {
    if (name === ENDING_SIGNALS.at(-1)) appendFileSync(log, `listens ${process.pid}\n`);
  });
