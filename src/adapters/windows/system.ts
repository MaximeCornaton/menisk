import { pressureOfRoom, worstOf } from "../../domain/room.ts";
import type { System } from "../../domain/system.ts";
import { NoAnswer } from "../no-answer.ts";
import { coresOf, lowerThan, machineOf, outlivedRoot, programName } from "./parse.ts";
import {
  allPids,
  coreRecords,
  creationTimeOf,
  currentProcess,
  isDenied,
  namedParentOf,
  parentOf,
  pathOf,
  performance,
  priorityClassOf,
  privateBytesOf,
  setPriorityClass,
} from "./win32.ts";

/** Stands for the start of a process that lives and is not ours to open: it names it as long as it lives. */
const DENIED = "denied";
const BYTES_PER_GB = 1024 ** 3;

export const windows: System = {
  pids: allPids,
  parentOf,
  // A process that Windows will not open (an elevated command) lives: read as ended, its place would be freed.
  startOf: (pid) => creationTimeOf(pid)?.toString() ?? (isDenied(pid) ? DENIED : undefined),
  survivorsOf(root) {
    // Alive, though not ours to read: nothing has ended.
    // A start that is not a FILETIME names no process of this system.
    if (!/^\d+$/.test(root.born) || isDenied(root.pid)) return [];
    const rootBorn = BigInt(root.born);
    // A process with this pid now is the one that creates its own children, never the root that ended.
    const holderBorn = creationTimeOf(root.pid);
    return allPids().filter((pid) => {
      const named = namedParentOf(pid);
      return (
        named !== undefined &&
        outlivedRoot({ pid: root.pid, born: rootBorn }, holderBorn, named.parent, named.born)
      );
    });
  },
  pathOf: (pid) => programName(pathOf(pid)),
  memoryOf: privateBytesOf,
  lowPriority(command, start) {
    const self = currentProcess();
    const before = priorityClassOf(self);
    const lower = lowerThan(before);
    const lowered = lower !== undefined && setPriorityClass(self, lower);
    try {
      // A process created now inherits the class: Microsoft Learn, CreateProcess and Scheduling Priorities.
      return start(command);
    } finally {
      if (lowered) setPriorityClass(self, before);
    }
  },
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
