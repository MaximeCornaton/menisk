import type { Pressure } from "../../domain/queue.ts";
import { BYTES_PER_KB } from "../../domain/units.ts";

export interface Stat {
  state: string;
  parent: number;
  /** Its process group and its session: their numbers are those of a pid, of the leader. */
  group: number;
  session: number;
  /** Clock ticks after the boot of the machine. */
  start: string;
}

/**
 * The line of /proc/<pid>/stat. The name of the program, between parentheses, may hold spaces and
 * parentheses: only the last closing one ends it.
 */
export function parseStat(text: string): Stat | undefined {
  const fields = text.slice(text.lastIndexOf(")") + 2).split(" ");
  const [state, parent, group, session] = fields;
  // proc(5): the state is field 3, the parent 4, the group 5, the session 6 and the start 22, which is the 20th after the name.
  const start = fields[19];
  if (!state || !parent || !group || !session || !start) return undefined;
  return { state, parent: Number(parent), group: Number(group), session: Number(session), start };
}

/** What `readlink` says of a file that was replaced or removed while it is in use is `<path> (deleted)`: it is still that path. */
export function withoutDeleted(link: string): string {
  return link.replace(DELETED_SUFFIX, "");
}

const DELETED_SUFFIX = / \(deleted\)$/;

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

/**
 * The pages of its own that a process has in /proc/<pid>/status, in memory or swapped: no page of a file and no
 * shared memory, so a sum over processes counts none of them twice. Undefined without the line (a kernel thread).
 */
export function parseAnonymous(text: string): number | undefined {
  const resident = kilobytes(text, "RssAnon");
  return resident === undefined ? undefined : resident + (kilobytes(text, "VmSwap") ?? 0);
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
 * average over 10 seconds moves within the pause of a waiting job, `POLL` at most.
 */
export function pressureOfStall({ some, full }: Stall): Pressure {
  if (full >= 10) return "critical";
  return some >= 10 ? "warning" : "normal";
}

/** A memory that is full to the point of killing is not told by waiting alone. */
const FULL_UNDER = 0.05;
const SHORT_UNDER = 0.1;

/** The memory of the machine or of a cgroup, and what is left of it before it reclaims or kills. */
export interface Room {
  size: number;
  left: number;
}

/** Bytes left of a cgroup with a limit: its pages of file that nobody uses are given back first. */
export function roomOfCgroup(limit: number, current: number, inactiveFile: number): Room {
  return { size: limit, left: Math.max(0, limit - current + inactiveFile) };
}

/**
 * The worst of everything known. PSI tells that tasks wait, not that the memory is full: with no swap
 * the kernel often kills before it has waited, so what is left counts too, in the machine and in
 * every cgroup that has a limit (the smaller of its memory.max and memory.high).
 */
export function pressureOf({ stalls, rooms }: { stalls: Stall[]; rooms: Room[] }): Pressure {
  const levels = [
    ...stalls.map(pressureOfStall),
    ...rooms.map(({ size, left }) =>
      left / size < FULL_UNDER ? "critical" : left / size < SHORT_UNDER ? "warning" : "normal",
    ),
  ];
  return LEVELS.find((level) => levels.includes(level)) ?? "normal";
}

const LEVELS: Pressure[] = ["critical", "warning"];

/** `inactive_file` of memory.stat, in bytes: what the kernel drops first. */
export function parseInactiveFile(text: string): number | undefined {
  const found = text.match(/^inactive_file (\d+)$/m)?.[1];
  return found === undefined ? undefined : Number(found);
}

/** The cgroup of this process, as the folders from the root of cgroup v2 down to it. */
export function parseCgroup(text: string): string[] | undefined {
  const line = text.split("\n").find((one) => one.startsWith("0::"));
  return line?.slice(3).split("/").filter(Boolean);
}

/** Bytes of memory.max, memory.high or memory.current; undefined for `max`. */
export function parseBytes(text: string): number | undefined {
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
