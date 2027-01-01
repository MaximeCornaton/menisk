import { readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ProcessMemory } from "../../domain/memory.ts";
import { startedAt } from "../../domain/processes.ts";
import type { System } from "../../domain/system.ts";
import { BYTES_PER_GB } from "../../domain/units.ts";
import { isFileSystemError } from "../file-system-error.ts";
import { isForGood, NoAnswer, RefusedFact, Unsupported } from "../no-answer.ts";
import { posixContainers } from "../posix/containers.ts";
import { askedPlace, type SessionCalls } from "../posix/session-calls.ts";
import type { Place } from "../posix/sessions.ts";
import {
  hasEnded,
  parseAllowedCpus,
  parseAnonymous,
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
  type Room,
  roomOfCgroup,
  withoutDeleted,
} from "./parse.ts";
import { placeBeside } from "./place-beside.ts";
import { sessionCalls } from "./session.ts";

const CGROUP = "/sys/fs/cgroup";
const CPUS = "/sys/devices/system/cpu";
const NO_LIMIT = Number.POSITIVE_INFINITY;
/** The codes of a file of /proc whose process has ended. */
const ENDED: readonly string[] = ["ENOENT", "ESRCH"];
/**
 * The codes of a file of /proc that a process lives behind and this one may not read. `hidepid=1` answers EPERM
 * (`proc_pid_permission` of the kernel, fs/proc/base.c). `hidepid=2` leaves the process out of the list, and answers
 * ENOENT by its number: it reads as ended.
 */
const REFUSED: readonly string[] = ["EACCES", "EPERM"];
/** The first process of the machine, or of the container. */
const FIRST_PID = 1;

/** Linux as seen from `root`: the real one is "", a test makes its own. */
export function linuxAt(
  root: string,
  user: number | undefined = process.getuid?.(),
  calls: SessionCalls = sessionCalls,
): System {
  const path = (name: string) => join(root, name);
  const read = (name: string) => readText(path(name));
  /** A file without which the machine cannot be judged: one that is not there will not come. */
  const required = (name: string, what: string): string => {
    const text = readTold(path(name), what);
    if (text === undefined) throw new RefusedFact(`Linux does not tell ${what} (no ${name})`);
    return text;
  };

  let boot: string | undefined;
  const bootId = (): string => {
    boot ??= required("/proc/sys/kernel/random/boot_id", "its boot").trim();
    if (!boot) throw new RefusedFact("Linux does not tell its boot (it is empty)");
    return boot;
  };

  const living = (text: string | undefined) => {
    const stat = parseStat(text ?? "");
    return stat && !hasEnded(stat) ? stat : undefined;
  };
  const alive = (pid: number) => living(read(`/proc/${pid}/stat`));
  /** This process has not ended: a file of its own that is refused or not there will not be told, ever. */
  const itself = () => {
    try {
      return living(required(`/proc/${process.pid}/stat`, "which process this is"));
    } catch (error) {
      if (isForGood(error)) throw error;
      // Not read this time, as for any other process: a stop goes on without it.
      return undefined;
    }
  };

  const meminfo = () => {
    const found = parseMeminfo(required("/proc/meminfo", "its memory"));
    if (!found) throw new NoAnswer("Linux does not tell its memory");
    return found;
  };

  /** Threads of one core count once, and only the cpus this process may run on count at all. */
  const physicalCores = (): number => {
    const allowed = parseAllowedCpus(required("/proc/self/status", "its cores"));
    if (allowed.length === 0) throw new NoAnswer("Linux does not tell its cores");
    // A machine that does not describe its topology counts each cpu as a core.
    const cores = allowed.map(
      (cpu) => read(`${CPUS}/cpu${cpu}/topology/thread_siblings_list`) ?? cpu,
    );
    return new Set(cores).size;
  };

  /**
   * What a container allows: the cgroup of this process and every one above it may set a limit, and
   * the smallest holds. Memory has two, memory.max (kills) and memory.high (throttles): both bind a plan, and
   * only the first is a limit the system kills at.
   */
  const limits = () => {
    // Without cgroup v2 a container's limits are in other files: they are unknown, not absent.
    const controllers = path(`${CGROUP}/cgroup.controllers`);
    if (readTold(controllers, "the limits of a container") === undefined) {
      throw new Unsupported(
        "this Linux has no cgroup v2, so the limits of a container are unknown",
      );
    }
    const folders = parseCgroup(read("/proc/self/cgroup") ?? "") ?? [];
    const levels = [CGROUP, ...folders.map((_, n) => join(CGROUP, ...folders.slice(0, n + 1)))];
    const memory: { limit: number; kills: number; folder: string }[] = [];
    let cpu = NO_LIMIT;
    for (const folder of levels) {
      const bound = (file: string) => parseBytes(read(join(folder, file)) ?? "") ?? NO_LIMIT;
      const kills = bound("memory.max");
      const limit = Math.min(kills, bound("memory.high"));
      if (limit !== NO_LIMIT) memory.push({ limit, kills, folder });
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
    const stat = pid === process.pid ? itself() : alive(pid);
    // The ticks count from the boot: the same pid and ticks after a reboot is another process.
    return stat && `${bootId()}:${stat.start}`;
  };
  /**
   * A container that restarts keeps the boot id of its host and starts its pids again: nothing of this boot is older
   * than the first process. Where that one is hidden (`hidepid`), the boot id alone tells.
   */
  const ofThisBoot = (born: string) => {
    const first = Number(alive(FIRST_PID)?.start ?? 0);
    return born.startsWith(`${bootId()}:`) && Number(startedAt(born)) >= first;
  };
  const memoryOf = (pid: number): ProcessMemory => {
    const rollup = parseRollup(read(`/proc/${pid}/smaps_rollup`) ?? "");
    if (rollup !== undefined) return { kind: "told", bytes: rollup };
    // Not readable (another user, an old kernel, a sandbox): the resident size and the swap, which
    // count a shared page once for each process that maps it.
    return memoryInStatus(pid, parseStatus);
  };
  /** What `parse` reads of the status of a process: a file that any user reads, with no walk of its pages. */
  const memoryInStatus = (
    pid: number,
    parse: (status: string) => number | undefined,
  ): ProcessMemory => {
    try {
      const status = readTold(path(`/proc/${pid}/status`), `the memory of process ${pid}`);
      if (status === undefined) return { kind: "ended" };
      const bytes = parse(status);
      return bytes === undefined ? { kind: "untold" } : { kind: "told", bytes };
    } catch (error) {
      if (!(error instanceof NoAnswer)) throw error;
      return { kind: "untold" };
    }
  };
  /** Whose process it is, asked of its folder. One that cannot be told is taken for ours, never left out. */
  const ownerOf = (pid: number): "ours" | "another" | "ended" => {
    try {
      const { uid } = statSync(path(`/proc/${pid}`));
      return user !== undefined && uid !== user ? "another" : "ours";
    } catch (error) {
      return saysEnded(error) ? "ended" : "ours";
    }
  };
  /** Not the same as ended: a file that exists and cannot be read is a process that is not told. */
  const placeOf = (pid: number): Place | undefined => {
    let text: string | undefined;
    try {
      text = readTold(path(`/proc/${pid}/stat`), `the session of process ${pid}`);
    } catch (error) {
      if (!(error instanceof NoAnswer && refused(error.cause))) throw error;
      const owner = ownerOf(pid);
      // It ended between the two questions.
      if (owner === "ended") return undefined;
      if (owner === "ours") throw error;
      // A /proc that hides what belongs to others (hidepid=1) lists their processes and refuses their files, but
      // getsid(2) asks no right over a process. One of another user may be ours (sudo, a setuid program): in the
      // session of a job it is a member. One of which even that is not told (it ended, or a security module refuses)
      // is left out: a process of another user must never leave every job of the machine unwatched.
      return askedPlace(calls, pid, undefined);
    }
    if (text === undefined) return undefined;
    const stat = parseStat(text);
    if (!stat) throw new NoAnswer(`Linux does not tell the session of process ${pid}`);
    return hasEnded(stat)
      ? undefined
      : { session: stat.session, group: stat.group, parent: stat.parent };
  };

  return {
    pids,
    parentOf: (pid) => alive(pid)?.parent,
    startOf,
    view() {
      // A /proc of another namespace (a sandbox that mounted none of its own) gives this process another number.
      const self = linkTold(path("/proc/self"), "which process this is");
      if (self !== String(process.pid)) return undefined;
      return linkTold(path("/proc/self/ns/pid"), "the namespace of this process");
    },
    containers: posixContainers({ pids, startOf, memoryOf, placeOf, ofThisBoot }),
    placeBeside,
    pathOf(pid) {
      try {
        // A program replaced on disk while it runs is still the same one.
        return withoutDeleted(readlinkSync(path(`/proc/${pid}/exe`)));
      } catch {
        return "";
      }
    },
    cwdOf(pid) {
      try {
        // A folder removed while the process works in it is still that path.
        return withoutDeleted(readlinkSync(path(`/proc/${pid}/cwd`)));
      } catch {
        return undefined;
      }
    },
    memoryOf,
    ownMemoryOf: (pid) => memoryInStatus(pid, parseAnonymous),
    // The status of another user's process is a file that any user reads: `ownMemoryOf` already tells of it.
    othersMemory: async () => new Map(),
    // A crash asks no program above here, so none is known to stay on its way out.
    leaving: () => [],
    appOf: () => undefined,
    // No hold yet: the inhibitor of systemd is not validated on a real desktop (GNOME, KDE), so none is claimed.
    keepAwake() {},
    // A crash is a signal here: no program above is asked anything.
    leaveCrashHandler() {},
    // It kills what it cannot give, in a container as outside one.
    lendsMemory: false,
    hardware() {
      const { memory, cpu } = limits();
      const bound = Math.min(meminfo().total, ...memory.map(({ limit }) => limit));
      return {
        memory: bound / BYTES_PER_GB,
        cores: Math.max(1, Math.floor(Math.min(physicalCores(), cpu))),
      };
    },
    ceiling() {
      const { memory } = limits();
      return Math.min(meminfo().total, ...memory.map(({ kills }) => kills)) / BYTES_PER_GB;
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
      return pressureOf({ stalls, rooms });
    },
  };
}

export const linux = linuxAt("");

/**
 * A file that is asked for: undefined when it is not there (its process has ended), `RefusedFact` when the system
 * forbids its reading, `NoAnswer` when the reading failed this time. `what` names the fact in the message.
 */
function readTold(file: string, what: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    if (saysEnded(error)) return undefined;
    const Untold = refused(error) ? RefusedFact : NoAnswer;
    throw new Untold(`Linux does not tell ${what} (${error.code})`, { cause: error });
  }
}

/**
 * Where a link of /proc points: undefined when it is not there or the system forbids its reading, `NoAnswer` when the
 * reading failed this time.
 */
function linkTold(link: string, what: string): string | undefined {
  try {
    return readlinkSync(link);
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    if (saysEnded(error) || refused(error)) return undefined;
    throw new NoAnswer(`Linux does not tell ${what} (${error.code})`, { cause: error });
  }
}

const saysEnded = (error: unknown) => isFileSystemError(error) && ENDED.includes(error.code);
const refused = (error: unknown) => isFileSystemError(error) && REFUSED.includes(error.code);

/** A file that the reader can do without: undefined whenever it cannot be read. */
function readText(file: string): string | undefined {
  try {
    return readTold(file, file);
  } catch (error) {
    if (error instanceof NoAnswer) return undefined;
    throw error;
  }
}

function names(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}
