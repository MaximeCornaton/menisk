import type { System } from "../../domain/system.ts";
import { hardware, pressure } from "./machine.ts";
import { programName } from "./parse.ts";
import { windowsBelowScreen } from "./priority.ts";
import { allPids, parentOf, pathOf, privateBytesOf, startOf } from "./win32.ts";

export const windows: System = {
  pids: allPids,
  parentOf,
  startOf,
  pathOf: (pid) => programName(pathOf(pid)),
  memoryOf: privateBytesOf,
  keepAwake() {},
  containers: undefined,
  belowScreen: windowsBelowScreen,
  hardware,
  pressure,
};
