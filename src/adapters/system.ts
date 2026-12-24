import type { System } from "../domain/system.ts";
import { type SystemName, systemName } from "./platform.ts";

/** Each module loads only on its own system: the others would not load. */
const LOADERS: Record<SystemName, () => Promise<System>> = {
  macos: async () => (await import("./macos/system.ts")).macos,
  linux: async () => (await import("./linux/system.ts")).linux,
  windows: async () => (await import("./windows/system.ts")).windows,
};

/**
 * The factory of `System`: the one place that chooses the system (`platform.ts` says which one it is) and the
 * only one that builds a `System`. `awake.ts` and `terminal-modes.ts` choose the awake clock and the modes of the
 * terminal alone, for the reasons they give; a guard in `tests/architecture.test.ts` allows no fourth.
 */
export const system: System = await LOADERS[systemName]();
