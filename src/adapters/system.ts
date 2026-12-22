import type { System } from "../domain/system.ts";

/** The only place that knows which system this is. Each module loads only on its own system: the others would not load. */
export const system: System =
  process.platform === "win32"
    ? (await import("./windows/system.ts")).windows
    : process.platform === "linux"
      ? (await import("./linux/system.ts")).linux
      : (await import("./macos/system.ts")).macos;
