import { type Dialect, posixDialect, windowsDialect } from "../domain/dialect.ts";
import type { System } from "../domain/system.ts";

/** The only place that reads which system this is (tests/architecture.test.ts holds it): everything else asks here. */
export const platform: NodeJS.Platform = process.platform;
export const onWindows = platform === "win32";

/** How this system writes a path and what its shell is told. */
export const dialect: Dialect = onWindows ? windowsDialect : posixDialect;

/** Each module loads only on its own system: the others would not load. */
export const system: System = onWindows
  ? (await import("./windows/system.ts")).windows
  : platform === "linux"
    ? (await import("./linux/system.ts")).linux
    : (await import("./macos/system.ts")).macos;
