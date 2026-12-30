import type { System } from "../domain/system.ts";
import { chooseSystem } from "./platform.ts";

/** Where the system is chosen (`platform.ts`). Each module loads only on its own system: the other would not load. */
export const system: System = await chooseSystem({
  linux: async () => (await import("./linux/system.ts")).linux,
  macos: async () => (await import("./macos/system.ts")).macos,
});
