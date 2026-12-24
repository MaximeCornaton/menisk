/** The systems Menisk runs on: one folder of `adapters/` holds the answers of each. */
export type SystemName = "macos" | "linux" | "windows";

/** The one place that reads which system this is: the modules that choose their own (`system`, `awake`, `terminal-modes`) ask it. */
export const systemName: SystemName =
  process.platform === "win32" ? "windows" : process.platform === "linux" ? "linux" : "macos";
