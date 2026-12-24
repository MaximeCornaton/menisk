import type { Containers } from "./container.ts";
import type { Hardware } from "./machine.ts";
import type { Found, Process } from "./processes.ts";
import type { Pressure } from "./queue.ts";
import type { WriteVerdict } from "./write-verdict.ts";

/**
 * The processes as one look finds them: a pid, its parent, its start and its memory are all asked of the same look,
 * and none is older than it. Windows reads one snapshot at the first question of a look; macOS and Linux read each
 * fact when it is asked. The next look reads again: a look is made by the act that needs it (see `System.look`).
 */
export interface ProcessLook {
  /** Every process that lives, with its parent: 0 where the parent named is no parent. Throws `NoAnswer` when the system does not list them. */
  processes(): readonly Process[];
  /**
   * When it started, as a text that never names another process, even after a reboot. Undefined for a process that
   * has ended. May throw `NoAnswer` where the system cannot tell (the snapshot of Windows, the boot of Linux).
   */
  startOf(pid: number): string | undefined;
  /** The file of its program, empty when the system does not tell. */
  pathOf(pid: number): string;
  /**
   * The folder it works in, as the system reports it (its real path), also when the folder was removed. Undefined for a
   * process that has ended or that the system does not let this user read, and always on Windows, where another
   * process's folder is only in its PEB.
   */
  cwdOf(pid: number): string | undefined;
  /** Bytes it needs, swapped or compressed memory included. 0 for a process that has ended. */
  memoryOf(pid: number): number;
}

/** How an end is asked: `ask` lets the process answer where the system can (TERM), `force` does not (KILL). */
export type Ending = "ask" | "force";

/** How far below the screen a command runs, on the scale of `nice`: the higher, the lower. */
export const BELOW_SCREEN = 10;

/** The start of a command below the screen in priority, each system by its own way. */
export interface BelowScreen {
  /**
   * Starts `command` below the screen: `spawn` is given the arguments to hand to the system, and what it gives is
   * given back. macOS and Linux put `nice` in front, which adds `BELOW_SCREEN` to the level of the caller; Windows
   * lowers the caller to that level first, and the command inherits it.
   */
  start<Started>(command: readonly string[], spawn: (argv: string[]) => Started): Started;
}

/** Everything Menisk asks of the system it runs on, answered by macOS, Linux and Windows alike. */
export interface System {
  /** A new look at the processes: made once by each act that reads them, never kept from one act to the next. */
  look(): ProcessLook;
  /**
   * Ends `target` only while it is the process that was found, as the system itself tells at the end: a process
   * that has ended, or whose pid was given to another, is left alone. macOS and Linux read the start just before
   * the signal, and signal when `target.born` and that start are both unreadable (a setuid program on macOS);
   * the window between the read and the signal remains. Windows holds a handle of the process, so its pid cannot
   * change hands while it is checked; it never ends a process for a `born` that is undefined, and an ask ends at
   * once, as Windows has no TERM.
   */
  end(target: Found, how: Ending): void;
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
  /** Undefined where the system has no container to hold a job: its commands are started and reached directly. */
  containers: Containers | undefined;
  /** How a command is started below the screen: see `BelowScreen`. */
  belowScreen: BelowScreen;
  /**
   * Keeps the machine from sleeping for being idle until this process ends, and only that: the lid, a low battery
   * and the heat still put it to sleep. Does nothing where the system has no tool for it: Linux and Windows.
   */
  keepAwake(pid: number): void;
  /**
   * What stops a write at this path, a file or a folder, as the system says it now, without writing anything. A path
   * that is not there says nothing. Never throws.
   */
  writeVerdict(path: string): WriteVerdict;
}
