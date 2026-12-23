import type { System } from "../domain/system.ts";
import { onLinux } from "./platform.ts";

/** Where the system is chosen (`platform.ts` says which one it is). Each module loads only on its own system: the other would not load. */
export const system: System = onLinux
  ? (await import("./linux/system.ts")).linux
  : (await import("./macos/system.ts")).macos;
