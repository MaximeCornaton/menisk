import { pressureOfRoom, worstOf } from "../../domain/room.ts";
import type { System } from "../../domain/system.ts";
import { NoAnswer } from "../no-answer.ts";
import { coresOf, lowerThan, machineOf, programName } from "./parse.ts";
import {
  allPids,
  coreRecords,
  creationTimeOf,
  currentProcess,
  parentOf,
  pathOf,
  performance,
  priorityClassOf,
  privateBytesOf,
  setPriorityClass,
} from "./win32.ts";

const BYTES_PER_GB = 1024 ** 3;

export const windows: System = {
  pids: allPids,
  parentOf,
  startOf: (pid) => creationTimeOf(pid)?.toString(),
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
