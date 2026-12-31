import { Unsupported } from "./no-answer.ts";
import { chooseSystem } from "./platform.ts";

/**
 * Where the awake clock is read: a file of its own and not `system.ts`, since the processes of a job are started
 * by code that waits on this clock, and a system that loads it must not be loaded by it. Each module loads only
 * on its own system, as in `system.ts`. An unknown system is refused at the reading and not here: the hook loads this
 * file, most often without a reading, and must say nothing there.
 */
export const awakeMilliseconds: () => number = await chooseSystem({
  linux: async () => (await import("./linux/awake.ts")).awakeMilliseconds,
  macos: async () => (await import("./macos/awake.ts")).awakeMilliseconds,
}).catch((refusal: unknown) => {
  if (!(refusal instanceof Unsupported)) throw refusal;
  return () => {
    throw refusal;
  };
});
