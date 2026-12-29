import type { TerminalModes } from "../domain/terminal-modes.ts";
import { chooseSystem } from "./platform.ts";

/** Where the modes of the terminal are changed. Each module loads only on its own system, as in `system.ts`. */
export const terminalModes: TerminalModes = await chooseSystem({
  linux: async () => (await import("./linux/terminal-modes.ts")).terminalModes,
  macos: async () => (await import("./macos/terminal-modes.ts")).terminalModes,
});
