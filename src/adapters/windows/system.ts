import type { System } from "../../domain/system.ts";
import { windowsEnd } from "./end.ts";
import { windowsLook } from "./look.ts";
import { hardware, pressure } from "./machine.ts";
import { programName } from "./parse.ts";
import { windowsBelowScreen } from "./priority.ts";
import { handles, pathOf, snapshots } from "./win32.ts";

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
  pressure,
};
