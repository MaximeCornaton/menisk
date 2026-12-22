import { readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { join } from "node:path";
import { BYTES_PER_GB } from "../../domain/machine.ts";
import type { Room } from "../../domain/room.ts";
import { NoAnswer, Unsupported } from "../no-answer.ts";
import { type PosixSystem, posixContainers } from "../posix/containers.ts";
import { posixEnd } from "../posix/end.ts";
import { posixLook } from "../posix/look.ts";
import { posixBelowScreen } from "../posix/priority.ts";
import type { Place } from "../posix/sessions.ts";
import {
  hasEnded,
  parseAllowedCpus,
  parseBytes,
  parseCgroup,
  parseCpuMax,
  parseInactiveFile,
  parseMeminfo,
  parseRollup,
  parseStall,
  parseStat,
  parseStatus,
  pressureOf,
  roomOfCgroup,
} from "./parse.ts";

const CGROUP = "/sys/fs/cgroup";
const CPUS = "/sys/devices/system/cpu";
const NO_LIMIT = Number.POSITIVE_INFINITY;

/** The Linux adapter of `System` (`system.ts` chooses it), as seen from `root`: the real one is "", a test makes its own. */
export function linuxAt(root: string, user: number | undefined = process.getuid?.()): PosixSystem {
  const path = (name: string) => join(root, name);
  const read = (name: string) => readText(path(name));

  let boot: string | undefined;
  const bootId = (): string => {
    boot ??= read("/proc/sys/kernel/random/boot_id")?.trim();
    if (!boot) throw new NoAnswer("Linux does not tell its boot");
    return boot;
  };

  const alive = (pid: number) => {
    const stat = parseStat(read(`/proc/${pid}/stat`) ?? "");
    return stat && !hasEnded(stat) ? stat : undefined;
  };

  const meminfo = () => {
    const found = parseMeminfo(read("/proc/meminfo") ?? "");
    if (!found) throw new NoAnswer("Linux does not tell its memory");
    return found;
  };

  /** Threads of one core count once, and only the cpus this process may run on count at all. */
  const physicalCores = (): number => {
    const allowed = parseAllowedCpus(read("/proc/self/status") ?? "");
    if (allowed.length === 0) throw new NoAnswer("Linux does not tell its cores");
    // A machine that does not describe its topology counts each cpu as a core.
    const cores = allowed.map(
      (cpu) => read(`${CPUS}/cpu${cpu}/topology/thread_siblings_list`) ?? cpu,
    );
    return new Set(cores).size;
  };

  /**
   * What a container allows: the cgroup of this process and every one above it may set a limit, and
   * the smallest holds. Memory has two, memory.max (kills) and memory.high (throttles): both bind.
   */
  const limits = () => {
    // Without cgroup v2 a container's limits are in other files: they are unknown, not absent.
    if (read(`${CGROUP}/cgroup.controllers`) === undefined) {
      throw new Unsupported(
        "this Linux has no cgroup v2, so the limits of a container are unknown",
      );
    }
    const folders = parseCgroup(read("/proc/self/cgroup") ?? "") ?? [];
    const levels = [CGROUP, ...folders.map((_, n) => join(CGROUP, ...folders.slice(0, n + 1)))];
    const memory: { limit: number; folder: string }[] = [];
    let cpu = NO_LIMIT;
    for (const folder of levels) {
      const bounds = ["memory.max", "memory.high"].map((file) =>
        parseBytes(read(join(folder, file)) ?? ""),
      );
      const limit = Math.min(...bounds.map((bound) => bound ?? NO_LIMIT));
      if (limit !== NO_LIMIT) memory.push({ limit, folder });
      cpu = Math.min(cpu, parseCpuMax(read(join(folder, "cpu.max")) ?? "") ?? NO_LIMIT);
    }
    return { memory, cpu, own: levels.at(-1) ?? CGROUP };
  };

  const pids = () => {
    const found = names(path("/proc")).filter((name) => /^\d+$/.test(name));
    if (found.length === 0) throw new NoAnswer("Linux does not list the processes");
    return found.map(Number);
  };
  const startOf = (pid: number) => {
    const stat = alive(pid);
    // The ticks count from the boot: the same pid and ticks after a reboot is another process.
    return stat && `${bootId()}:${stat.start}`;
  };
  const memoryOf = (pid: number) => {
    const rollup = parseRollup(read(`/proc/${pid}/smaps_rollup`) ?? "");
    // Not readable (another user, an old kernel, a sandbox): the resident size and the swap, which
    // count a shared page once for each process that maps it.
    return rollup ?? parseStatus(read(`/proc/${pid}/status`) ?? "");
  };
  const ownedByAnother = (pid: number) => {
    try {
      return user !== undefined && statSync(path(`/proc/${pid}`)).uid !== user;
    } catch {
      return false;
    }
  };
  /** Not the same as ended: a file that exists and cannot be read is a process that is not told. */
  const placeOf = (pid: number): Place | undefined => {
    let text: string;
    try {
      text = readFileSync(path(`/proc/${pid}/stat`), "utf8");
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code === "ENOENT" || code === "ESRCH") return undefined;
      // A /proc that hides what belongs to others (hidepid) lists their processes and refuses their files:
      // a process of another user is never one of ours, which started them all.
      if (code === "EACCES" && ownedByAnother(pid)) return undefined;
      throw new NoAnswer(`Linux does not tell the session of process ${pid} (${code})`);
    }
    const stat = parseStat(text);
    if (!stat) throw new NoAnswer(`Linux does not tell the session of process ${pid}`);
    return hasEnded(stat)
      ? undefined
      : { session: stat.session, group: stat.group, parent: stat.parent };
  };

  const pathOf = (pid: number) => {
    try {
      // A program replaced on disk while it runs is still the same one.
      return readlinkSync(path(`/proc/${pid}/exe`)).replace(/ \(deleted\)$/, "");
    } catch {
      return "";
    }
  };
  const reads = { pids, parentOf: (pid: number) => alive(pid)?.parent, startOf, pathOf, memoryOf };

  return {
    look: () => posixLook(reads),
    end: posixEnd(startOf),
    containers: posixContainers({ pids, startOf, memoryOf, placeOf }),
    belowScreen: posixBelowScreen,
    // No hold yet: the inhibitor of systemd is not validated on a real desktop (GNOME, KDE), so none is claimed.
    keepAwake() {},
    hardware() {
      const { memory, cpu } = limits();
      const bound = Math.min(meminfo().total, ...memory.map(({ limit }) => limit));
      return {
        memory: bound / BYTES_PER_GB,
        cores: Math.max(1, Math.floor(Math.min(physicalCores(), cpu))),
      };
    },
    pressure() {
      const { memory, own } = limits();
      const stalls = [read("/proc/pressure/memory"), read(join(own, "memory.pressure"))].flatMap(
        (text) => parseStall(text ?? "") ?? [],
      );
      const machine = meminfo();
      const rooms: Room[] = [{ size: machine.total, left: machine.available }];
      for (const { limit, folder } of memory) {
        const current = parseBytes(read(join(folder, "memory.current")) ?? "");
        const inactive = parseInactiveFile(read(join(folder, "memory.stat")) ?? "") ?? 0;
        if (current !== undefined) rooms.push(roomOfCgroup(limit, current, inactive));
      }
      const pressure = pressureOf({ stalls, rooms });
      if (pressure === undefined) throw new NoAnswer("Linux does not tell the size of its memory");
      return pressure;
    },
  };
}

export const linux = linuxAt("");

/** Undefined when the file is not there, as for a process that has ended. */
function readText(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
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
