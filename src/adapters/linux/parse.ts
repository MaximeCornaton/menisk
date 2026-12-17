import type { Pressure } from "../../domain/queue.ts";

const BYTES_PER_KB = 1024;

export interface Stat {
  state: string;
  parent: number;
  /** Clock ticks after the boot of the machine. */
  start: string;
}

/**
 * The line of /proc/<pid>/stat. The name of the program, between parentheses, may hold spaces and
 * parentheses: only the last closing one ends it.
 */
export function parseStat(text: string): Stat | undefined {
  const fields = text.slice(text.lastIndexOf(")") + 2).split(" ");
  const [state, parent] = fields;
  // proc(5): the state is field 3, the parent 4 and the start 22, which is the 20th after the name.
  const start = fields[19];
  if (!state || !parent || !start) return undefined;
  return { state, parent: Number(parent), start };
}

/** A zombie (Z) has ended and only waits for its parent to read its exit code; X is gone. */
export function hasEnded({ state }: Stat): boolean {
  return state === "Z" || state === "X" || state === "x";
}

/** What /proc/<pid>/smaps_rollup says a process needs: Pss shares a page between those that map it. */
export function parseRollup(text: string): number | undefined {
  const pss = kilobytes(text, "Pss");
  const swapPss = kilobytes(text, "SwapPss");
  return pss === undefined || swapPss === undefined ? undefined : pss + swapPss;
}

/** What /proc/<pid>/status says: counts a shared page for each process, the most it can need. */
export function parseStatus(text: string): number {
  return (kilobytes(text, "VmRSS") ?? 0) + (kilobytes(text, "VmSwap") ?? 0);
}

export function parseMeminfo(text: string): { total: number; available: number } | undefined {
  const total = kilobytes(text, "MemTotal");
  const available = kilobytes(text, "MemAvailable");
  return total === undefined || available === undefined ? undefined : { total, available };
}

/** Bytes of a line such as `Pss:   1234 kB`. */
function kilobytes(text: string, name: string): number | undefined {
  const found = text.match(new RegExp(`^${name}:\\s+(\\d+) kB$`, "m"));
  return found?.[1] === undefined ? undefined : Number(found[1]) * BYTES_PER_KB;
}

/** Percent of the last 10 seconds in which some tasks, then all of them, waited for memory. */
export interface Stall {
  some: number;
  full: number;
}

export function parseStall(text: string): Stall | undefined {
  const average = (kind: string) => text.match(new RegExp(`^${kind} avg10=([\\d.]+)`, "m"))?.[1];
  const [some, full] = [average("some"), average("full")];
  return some === undefined || full === undefined
    ? undefined
    : { some: Number(some), full: Number(full) };
}

/**
 * Warning when a tenth of the time some task waits for memory: below, it is the noise of ordinary
 * reclaim. Critical when a tenth of the time every task waits at once: the machine thrashes. The
 * average over 10 seconds moves within the 2 seconds a waiting job asks again.
 */
export function pressureOfStall({ some, full }: Stall): Pressure {
  if (full >= 10) return "critical";
  return some >= 10 ? "warning" : "normal";
}

/** Without PSI: warning under a tenth of the memory available, critical under a twentieth. */
export function pressureOfAvailable({ total, available }: { total: number; available: number }) {
  const free = available / total;
  if (free < 0.05) return "critical";
  return free < 0.1 ? "warning" : "normal";
}

/** The cgroup of this process, as the folders from the root of cgroup v2 down to it. */
export function parseCgroup(text: string): string[] | undefined {
  const line = text.split("\n").find((one) => one.startsWith("0::"));
  return line?.slice(3).split("/").filter(Boolean);
}

/** Bytes of memory.max, undefined for `max`. */
export function parseMemoryMax(text: string): number | undefined {
  return /^\d+$/.test(text.trim()) ? Number(text) : undefined;
}

/** Cores of cpu.max, `<quota> <period>` in microseconds, undefined for `max`. */
export function parseCpuMax(text: string): number | undefined {
  const [quota = "", period = ""] = text.trim().split(" ");
  const cores = Number(quota) / Number(period);
  return Number.isFinite(cores) ? cores : undefined;
}

/** The cpus this process may run on, from `Cpus_allowed_list: 0-3,8` of /proc/self/status. */
export function parseAllowedCpus(text: string): number[] {
  const list = text.match(/^Cpus_allowed_list:\s+(\S+)$/m)?.[1] ?? "";
  return list.split(",").flatMap((part) => {
    const [first = Number.NaN, last = first] = part.split("-").map(Number);
    return !part || Number.isNaN(first)
      ? []
      : Array.from({ length: last - first + 1 }, (_, n) => first + n);
  });
}
