import type { Containers } from "./container.ts";
import type { OthersMemory } from "./holder.ts";
import type { Hardware } from "./machine.ts";
import type { ProcessMemory } from "./memory.ts";
import type { PlaceBeside } from "./place-beside.ts";
import type { Pressure } from "./queue.ts";

/** Everything Menisk asks of the system it runs on, answered by macOS and by Linux alike. */
export interface System {
  /** Every process that lives. Throws `NoAnswer` when the system does not list them. */
  pids(): readonly number[];
  /** Undefined for a process that has ended, even when its parent has not read its exit code yet. */
  parentOf(pid: number): number | undefined;
  /** When it started, as a text that never names another process, even after a reboot. Undefined for a process that has ended. */
  startOf(pid: number): string | undefined;
  /**
   * Which processes a pid is read among, as one text: two programs that read the same ones give the same. Undefined
   * where this process cannot tell. Throws `NoAnswer` when the system does not tell this time.
   */
  view(): string | undefined;
  /** The file of its program, empty when the system does not tell. */
  pathOf(pid: number): string;
  /**
   * The folder it works in, as the system reports it (its real path), also when the folder was removed. Undefined for a
   * process that has ended or that the system does not let this user read. A step the Windows adapter is forced to
   * answer when it lands: another process's folder is only in its PEB there.
   */
  cwdOf(pid: number): string | undefined;
  /** What it needs. Says what it does not know, and throws for none of it. */
  memoryOf(pid: number): ProcessMemory;
  /** A figure cheap enough to ask of every process: `memoryOf`, else its own pages alone. It bounds what `holderOf` keeps. */
  ownMemoryOf(pid: number): ProcessMemory;
  /**
   * What the system's own tool tells of the processes that this user may not read: the one reader of their memory.
   * Empty when it does not answer, and where `ownMemoryOf` already tells of them; it throws for nothing. It takes
   * seconds: `unwanted` is aborted by who no longer wants the answer, which ends the reading.
   */
  othersMemory(unwanted?: AbortSignal): Promise<OthersMemory>;
  /**
   * The programs of this user on their way out, which run nothing any more and still have their memory: most for an
   * instant, and on macOS for ever one that crashed under a reporter that never answers (see `leaveCrashHandler`).
   * Throws `NoAnswer` when the system does not list the processes.
   */
  leaving(): readonly number[];
  /** The application a program was started from, by the name a person knows; undefined when the system names none. */
  appOf(pid: number): string | undefined;
  /** Throws `NoAnswer` when the system does not tell. */
  hardware(): Hardware;
  /**
   * GB at which the system kills what is above it: the RAM, and the limit of a container that kills. Never a limit
   * that only throttles. Throws `Unsupported` where the system can never tell (Linux without cgroup v2), `NoAnswer`
   * when it does not tell now.
   */
  ceiling(): number;
  /** Throws `NoAnswer` when the system does not tell. */
  pressure(): Pressure;
  /**
   * Whether memory the machine does not have is lent (compressed, swapped), where another system would kill a
   * process to get it back.
   */
  lendsMemory: boolean;
  containers: Containers;
  /** The place beside the queue, held on a folder that is there (see `PlaceBeside`). */
  placeBeside(folder: string): PlaceBeside;
  /**
   * Keeps the machine from sleeping for being idle until this process ends, and only that: the lid, a low battery
   * and the heat still put it to sleep. Does nothing where the system has no tool for it.
   */
  keepAwake(pid: number): void;
  /**
   * From now on, a crash of this process, and of every one it starts, is told to the system alone, and no longer to the
   * program they were started under. macOS holds a process that crashes, with its memory, until the reporter it was
   * given answers: under an editor whose reporter is broken, it never ends. Does nothing where no such thing is inherited.
   */
  leaveCrashHandler(): void;
}
