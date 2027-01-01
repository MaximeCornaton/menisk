import { totalmem } from "node:os";
import { startedAt } from "../../domain/processes.ts";
import type { System } from "../../domain/system.ts";
import { BYTES_PER_GB } from "../../domain/units.ts";
import { NoAnswer, RefusedFact } from "../no-answer.ts";
import { posixContainers } from "../posix/containers.ts";
import { leaveCrashHandler } from "./crash-handler.ts";
import { holdAwake, startHolder } from "./holder.ts";
import { allPids, folderOf, isLeaving, memoryOf, parentOf, pathOf, startOf } from "./libproc.ts";
import { placeBeside } from "./place-beside.ts";
import { appOf } from "./responsible.ts";
import { placeOf } from "./session.ts";
import { bootTime, PRESSURE_LEVEL, sysctlNumber } from "./sysctl.ts";
import { topMemory } from "./top.ts";

const pids = () => Array.from(allPids());
const born = (pid: number) => startOf(pid)?.toString();
/** The one view of a Mac, which has no namespaces of processes. */
const VIEW = "macos";
/** A text that is no start of macOS is of no boot of it. */
const ofThisBoot = (start: string) => Number(startedAt(start)) >= Number(bootTime());

/** Bun answers 0 bytes where the system refuses them: a Mac of no memory would hold back every job, for ever. */
const ram = () => {
  const bytes = totalmem();
  if (bytes === 0) throw new RefusedFact("macOS refuses to tell its memory");
  return bytes / BYTES_PER_GB;
};

export const macos: System = {
  pids,
  parentOf,
  startOf: born,
  view: () => VIEW,
  pathOf,
  cwdOf: folderOf,
  memoryOf,
  ownMemoryOf: memoryOf,
  othersMemory: (unwanted) => topMemory({ unwanted }),
  leaving: () => pids().filter(isLeaving),
  appOf,
  keepAwake: (pid) => startHolder(...holdAwake(pid)),
  leaveCrashHandler,
  lendsMemory: true,
  containers: posixContainers({
    pids,
    startOf: born,
    memoryOf,
    placeOf,
    ofThisBoot,
  }),
  placeBeside,
  hardware() {
    const cores = sysctlNumber("hw.physicalcpu", "its number of cores");
    if (!cores) throw new NoAnswer("macOS does not tell its number of cores");
    return { memory: ram(), cores };
  },
  ceiling: ram,
  pressure() {
    const level = sysctlNumber("kern.memorystatus_vm_pressure_level", "its memory pressure");
    const pressure = PRESSURE_LEVEL[level ?? 0];
    if (!pressure) throw new NoAnswer(`macOS does not tell its memory pressure (${level})`);
    return pressure;
  },
};
