import type { Containers } from "./container.ts";
import type { Hardware } from "./machine.ts";
import type { Found, Process } from "./processes.ts";
import type { Pressure } from "./queue.ts";

/**
 * How far below the screen a command runs, on the scale of `nice` (the higher, the lower): the same number is asked
 * of every system. `nice` adds it to the priority of the one that starts the command; Windows sets it on the one that
 * starts the command, and leaves one that is already lower than that as it is.
 */
export const BELOW_SCREEN = 10;

/**
 * How a system starts a command below the screen in priority (a strategy: each system brings its own, and `System`
 * is the port every caller goes through). The command and all it starts are created below:
 * the priority is in place before the command exists, never set once it runs.
 */
export interface BelowScreen {
  /**
   * Calls `spawn` with the command to start, which carries the priority itself where the system can (`nice`), and
   * gives what `spawn` gives. Where it cannot, the system lowers the very process that starts the command first
   * (Windows gives a child the priority class of its parent), and never raises it.
   */
  start<Started>(command: readonly string[], spawn: (command: string[]) => Started): Started;
}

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
  /** Bytes it needs, swapped or compressed memory included. 0 for a process that has ended. */
  memoryOf(pid: number): number;
}

/** How an end is asked: `ask` lets the process answer where the system can (TERM), `force` does not (KILL). */
export type Ending = "ask" | "force";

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
  /** Throws `NoAnswer` when the system does not tell. */
  pressure(): Pressure;
  /** Undefined where the system has no container to hold a job: its commands are started and reached directly. */
  containers: Containers | undefined;
  /** How a command is started below the screen in priority. */
  belowScreen: BelowScreen;
  /**
   * Keeps the machine from sleeping for being idle until this process ends, and only that: the lid, a low battery
   * and the heat still put it to sleep. Does nothing where the system has no tool for it: Linux and Windows.
   */
  keepAwake(pid: number): void;
}
