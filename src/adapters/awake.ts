import { onLinux } from "./platform.ts";

/**
 * Where the awake clock is read: a file of its own and not `system.ts`, since the processes of a job are started
 * by code that waits on this clock, and a system that loads it must not be loaded by it. Each module loads only
 * on its own system, as in `system.ts`.
 */
export const awakeMilliseconds: () => number = onLinux
  ? (await import("./linux/awake.ts")).awakeMilliseconds
  : (await import("./macos/awake.ts")).awakeMilliseconds;
