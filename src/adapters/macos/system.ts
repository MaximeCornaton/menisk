import { totalmem } from "node:os";
import { BYTES_PER_GB } from "../../domain/machine.ts";
import { NoAnswer } from "../no-answer.ts";
import { posixBelowScreen } from "../posix/below-screen.ts";
import { type PosixSystem, posixContainers } from "../posix/containers.ts";
import { posixEnd } from "../posix/end.ts";
import { posixLook } from "../posix/look.ts";
import { writeVerdict } from "../posix/write-verdict.ts";
import { holdAwake, startHolder } from "./holder.ts";
import { allPids, folderOf, footprintOf, parentOf, pathOf, startOf } from "./libproc.ts";
import { placeOf } from "./session.ts";
import { PRESSURE_LEVEL, sysctlNumber } from "./sysctl.ts";

const pids = () => Array.from(allPids());
const born = (pid: number) => startOf(pid)?.toString();

const reads = { pids, parentOf, startOf: born, pathOf, cwdOf: folderOf, memoryOf: footprintOf };
const ram = () => totalmem() / BYTES_PER_GB;

/** The macOS adapter of `System`: assembles the port from libproc and the POSIX factories; `system.ts` chooses it. */
export const macos: PosixSystem = {
  look: () => posixLook(reads),
  end: posixEnd(born),
  keepAwake: (pid) => startHolder(...holdAwake(pid)),
  containers: posixContainers({ pids, startOf: born, memoryOf: footprintOf, placeOf }),
  writeVerdict,
  belowScreen: posixBelowScreen,
  hardware() {
    const cores = sysctlNumber("hw.physicalcpu");
    if (!cores) throw new NoAnswer("macOS does not tell its number of cores");
    return { memory: ram(), cores };
  },
  ceiling: ram,
  pressure() {
    const level = sysctlNumber("kern.memorystatus_vm_pressure_level");
    const pressure = PRESSURE_LEVEL[level ?? 0];
    if (!pressure) throw new NoAnswer(`macOS does not tell its memory pressure (${level})`);
    return pressure;
  },
};
