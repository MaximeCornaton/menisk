import { type SystemName, systemName } from "./platform.ts";

/**
 * Where the awake clock is read: a file of its own and not `system.ts`, since the processes of a job are started
 * by code that waits on this clock, and a system that loads it must not be loaded by it. Each module loads only
 * on its own system, as in `system.ts`.
 */
const LOADERS: Record<SystemName, () => Promise<() => number>> = {
  macos: async () => (await import("./macos/awake.ts")).awakeMilliseconds,
  linux: async () => (await import("./linux/awake.ts")).awakeMilliseconds,
  windows: async () => (await import("./windows/awake.ts")).awakeMilliseconds,
};

export const awakeMilliseconds: () => number = await LOADERS[systemName]();
