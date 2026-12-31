import { join } from "node:path";

/** The file to load before a program (`--preload`) that cannot read the memory at which the machine kills. */
export const UNREAD = join(import.meta.dir, "unread-ceiling.ts");
/** What `menisk run` then says before it starts the command: a message that a test can ask for. */
export const NOT_GUARDED =
  "the memory at which the machine kills, or its pressure, cannot be read: this run is not guarded";
