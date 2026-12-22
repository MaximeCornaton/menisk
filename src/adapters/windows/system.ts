import type { System } from "../../domain/system.ts";
import { hardware, pressure } from "./machine.ts";
import { programName } from "./parse.ts";
import { windowsBelowScreen } from "./priority.ts";
import { allPids, creationTimeOf, parentOf, pathOf, privateBytesOf } from "./win32.ts";

export const windows: System = {
  pids: allPids,
  parentOf,
  startOf: (pid) => creationTimeOf(pid)?.toString(),
  pathOf: (pid) => programName(pathOf(pid)),
  memoryOf: privateBytesOf,
  keepAwake() {},
  containers: undefined,
  belowScreen: windowsBelowScreen,
  hardware,
  pressure,
};
