import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import type { System } from "../../domain/system.ts";
import { NoAnswer } from "../no-answer.ts";
import {
  hasEnded,
  parseAllowedCpus,
  parseCgroup,
  parseCpuMax,
  parseMeminfo,
  parseMemoryMax,
  parseRollup,
  parseStall,
  parseStat,
  parseStatus,
  pressureOfAvailable,
  pressureOfStall,
} from "./parse.ts";

const BYTES_PER_GB = 1024 ** 3;
const CGROUP = "/sys/fs/cgroup";
const CPUS = "/sys/devices/system/cpu";
const NO_LIMIT = Number.POSITIVE_INFINITY;

export const linux: System = {
  pids() {
    const pids = names("/proc").filter((name) => /^\d+$/.test(name));
    if (pids.length === 0) throw new NoAnswer("Linux does not list the processes");
    return pids.map(Number);
  },
  parentOf: (pid) => alive(pid)?.parent,
  startOf(pid) {
    const stat = alive(pid);
    // The ticks count from the boot: the same pid and ticks after a reboot is another process.
    return stat && `${bootId()}:${stat.start}`;
  },
  pathOf(pid) {
    try {
      // A program replaced on disk while it runs is still the same one.
      return readlinkSync(`/proc/${pid}/exe`).replace(/ \(deleted\)$/, "");
    } catch {
      return "";
    }
  },
  memoryOf(pid) {
    const rollup = parseRollup(read(`/proc/${pid}/smaps_rollup`) ?? "");
    // Not readable (another user, an old kernel, a sandbox): the resident size and the swap, which
    // count a shared page once for each process that maps it.
    return rollup ?? parseStatus(read(`/proc/${pid}/status`) ?? "");
  },
  hardware() {
    const { memory, cpu } = limits();
    return {
      memory: Math.min(memoryOfMachine(), memory?.bytes ?? NO_LIMIT) / BYTES_PER_GB,
      cores: Math.max(1, Math.floor(Math.min(physicalCores(), cpu))),
    };
  },
  pressure() {
    // The cgroup that holds the memory back tells more than the machine does.
    const folder = limits().memory?.folder;
    const text = (folder && read(join(folder, "memory.pressure"))) || read("/proc/pressure/memory");
    const stall = parseStall(text ?? "");
    if (stall) return pressureOfStall(stall);
    const meminfo = parseMeminfo(read("/proc/meminfo") ?? "");
    if (!meminfo) throw new NoAnswer("Linux does not tell its memory pressure");
    return pressureOfAvailable(meminfo);
  },
};

let boot: string | undefined;
function bootId(): string {
  boot ??= read("/proc/sys/kernel/random/boot_id")?.trim();
  if (!boot) throw new NoAnswer("Linux does not tell its boot");
  return boot;
}

function alive(pid: number) {
  const stat = parseStat(read(`/proc/${pid}/stat`) ?? "");
  return stat && !hasEnded(stat) ? stat : undefined;
}

function memoryOfMachine(): number {
  const meminfo = parseMeminfo(read("/proc/meminfo") ?? "");
  if (!meminfo) throw new NoAnswer("Linux does not tell its memory");
  return meminfo.total;
}

/** Threads of one core count once, and only the cpus this process may run on count at all. */
function physicalCores(): number {
  const allowed = parseAllowedCpus(read("/proc/self/status") ?? "");
  if (allowed.length === 0) throw new NoAnswer("Linux does not tell its cores");
  // A machine that does not describe its topology counts each cpu as a core.
  const cores = allowed.map(
    (cpu) => read(`${CPUS}/cpu${cpu}/topology/thread_siblings_list`) ?? cpu,
  );
  return new Set(cores).size;
}

/** What a container allows. The folder of the cgroup and every one above it may set a limit: the smallest holds. */
function limits(): { memory?: { bytes: number; folder: string }; cpu: number } {
  const path = parseCgroup(read("/proc/self/cgroup") ?? "") ?? [];
  const folders = [CGROUP, ...path.map((_, n) => join(CGROUP, ...path.slice(0, n + 1)))];
  let memory: { bytes: number; folder: string } | undefined;
  let cpu = NO_LIMIT;
  for (const folder of folders) {
    const bytes = parseMemoryMax(read(join(folder, "memory.max")) ?? "");
    if (bytes !== undefined && bytes < (memory?.bytes ?? NO_LIMIT)) memory = { bytes, folder };
    cpu = Math.min(cpu, parseCpuMax(read(join(folder, "cpu.max")) ?? "") ?? NO_LIMIT);
  }
  return memory ? { memory, cpu } : { cpu };
}

/** Undefined when the file is not there, as for a process that has ended. */
function read(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

function names(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}
