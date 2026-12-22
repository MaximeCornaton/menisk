import { totalmem } from "node:os";
import type { System } from "../../domain/system.ts";
import { NoAnswer } from "../no-answer.ts";
import { posixContainers } from "../posix/containers.ts";
import { startHolder } from "./holder.ts";
import { allPids, footprintOf, parentOf, pathOf, startOf } from "./libproc.ts";
import { placeOf } from "./session.ts";
import { PRESSURE_LEVEL, sysctlNumber } from "./sysctl.ts";

const BYTES_PER_GB = 1024 ** 3;

const pids = () => Array.from(allPids());
const born = (pid: number) => startOf(pid)?.toString();

export const macos: System = {
  pids,
  parentOf,
  startOf: born,
  pathOf,
  memoryOf: footprintOf,
  // `-i`: idle sleep only, never `-s`, which resists the lid on a charger. `-w` ends it with the pid.
  keepAwake: (pid) => startHolder("caffeinate", "-i", "-w", String(pid)),
  containers: posixContainers({ pids, startOf: born, memoryOf: footprintOf, placeOf }),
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
