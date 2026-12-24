import type { System } from "../../domain/system.ts";
import { windowsBelowScreen } from "./below-screen.ts";
import { windowsEnd } from "./end.ts";
import { windowsLook } from "./look.ts";
import { hardware, pressure, ram } from "./machine.ts";
import { programName, verdictOfStatus } from "./parse.ts";
import { handles, openStatus, pathOf, snapshots } from "./win32.ts";

/** The Windows adapter of `System`: assembles the port from its own FFI facade (`win32.ts`); `system.ts` chooses it. */
export const windows: System = {
  look: () =>
    windowsLook(
      () => snapshots.read(),
      (pid) => programName(pathOf(pid)),
    ),
  end: windowsEnd(handles),
  keepAwake() {},
  containers: undefined,
  belowScreen: windowsBelowScreen,
  hardware,
  // Windows kills nothing for memory: a process that runs away above the RAM is what the watch is for, as on macOS.
  ceiling: ram,
  pressure,
  writeVerdict: (path) => verdictOfStatus(openStatus(path)),
};
