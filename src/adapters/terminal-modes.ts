import type { TerminalModes } from "../domain/terminal-modes.ts";
import { type SystemName, systemName } from "./platform.ts";

/**
 * Where the modes of the terminal are changed: a file of its own and not `system.ts`, since only a screen needs them.
 * Each module loads only on its own system, as in `system.ts`.
 */
const LOADERS: Record<SystemName, () => Promise<TerminalModes>> = {
  macos: async () => (await import("./macos/terminal-modes.ts")).terminalModes,
  linux: async () => (await import("./linux/terminal-modes.ts")).terminalModes,
  windows: async () => (await import("./windows/terminal-modes.ts")).terminalModes,
};

export const terminalModes: TerminalModes = await LOADERS[systemName]();
