import { totalmem } from "node:os";
import type { System } from "../../domain/system.ts";
import { lowerWithNice } from "../nice.ts";
import { NoAnswer } from "../no-answer.ts";
import { allPids, footprintOf, parentOf, pathOf, startOf } from "./libproc.ts";
import { PRESSURE_LEVEL, sysctlNumber } from "./sysctl.ts";

const BYTES_PER_GB = 1024 ** 3;

export const macos: System = {
  pids: () => Array.from(allPids()),
  parentOf,
  startOf: (pid) => startOf(pid)?.toString(),
  pathOf,
  memoryOf: footprintOf,
  survivorsOf: () => [],
  lowPriority: lowerWithNice,
  hardware() {
    const cores = sysctlNumber("hw.physicalcpu");
    if (!cores) throw new NoAnswer("macOS does not tell its number of cores");
    return { memory: totalmem() / BYTES_PER_GB, cores };
  },
  pressure() {
    const level = sysctlNumber("kern.memorystatus_vm_pressure_level");
    const pressure = PRESSURE_LEVEL[level ?? 0];
    if (!pressure) throw new NoAnswer(`macOS does not tell its memory pressure (${level})`);
    return pressure;
  },
};
