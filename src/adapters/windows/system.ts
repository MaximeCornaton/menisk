import { BYTES_PER_GB } from "../../domain/machine.ts";
import { pressureOfRoom, worstOf } from "../../domain/room.ts";
import type { System } from "../../domain/system.ts";
import { NoAnswer } from "../no-answer.ts";
import { windowsContainers } from "./containers.ts";
import { coresOf, machineOf, programName } from "./parse.ts";
import {
  allPids,
  coreRecords,
  creationTimeOf,
  isDenied,
  parentOf,
  pathOf,
  performance,
  privateBytesOf,
  terminateIdentity,
} from "./win32.ts";

/** Stands for the start of a process that lives and is not ours to open: it names it as long as it lives. */
const DENIED = "denied";

// A process that Windows will not open (an elevated command) lives: read as ended, its place would be freed.
const startOf = (pid: number) =>
  creationTimeOf(pid)?.toString() ?? (isDenied(pid) ? DENIED : undefined);

export const windows: System = {
  pids: allPids,
  parentOf,
  startOf,
  pathOf: (pid) => programName(pathOf(pid)),
  memoryOf: privateBytesOf,
  containers: windowsContainers({ startOf, parentOf }),
  // Windows has no priority that Menisk asks for: the command runs at its own.
  lowered: (command) => [...command],
  end: ({ pid, born }) => terminateIdentity(pid, born),
  hardware() {
    const { records, used } = coreRecords();
    const cores = coresOf(records, used);
    if (cores === 0) throw new NoAnswer("Windows does not tell its cores");
    return { memory: machineOf(performance()).memory / BYTES_PER_GB, cores };
  },
  pressure() {
    const { physical, commit } = machineOf(performance());
    if (physical.size === 0 || commit.size === 0)
      throw new NoAnswer("Windows does not tell its memory");
    return worstOf([pressureOfRoom(physical), pressureOfRoom(commit)]);
  },
};
