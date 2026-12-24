import type { TerminalModes } from "../domain/terminal-modes.ts";
import { onLinux } from "./platform.ts";

/** Where the modes of the terminal are changed. Each module loads only on its own system, as in `system.ts`. */
export const terminalModes: TerminalModes = onLinux
  ? (await import("./linux/terminal-modes.ts")).terminalModes
  : (await import("./macos/terminal-modes.ts")).terminalModes;
