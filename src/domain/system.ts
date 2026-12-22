import type { Containers } from "./container.ts";
import type { Hardware } from "./machine.ts";
import type { Pressure } from "./queue.ts";

/** The priority of a command below the screen, on the scale of `nice`: the same number is asked of every system. */
export const BELOW_SCREEN = 10;

/** How a system starts a command below the screen in priority: before it starts, and once it has. */
export interface BelowScreen {
  /** The command to start, which carries the priority itself where the system can do it (`nice`). */
  command(command: readonly string[]): string[];
  /** Called with the pid of what was started from `command`: lowers it where the command could not. */
  started(pid: number): void;
}

/** Everything Menisk asks of the system it runs on, answered by macOS and by Linux alike. */
export interface System {
  /** Every process that lives. Throws `NoAnswer` when the system does not list them. */
  pids(): readonly number[];
  /** Undefined for a process that has ended, even when its parent has not read its exit code yet. */
  parentOf(pid: number): number | undefined;
  /** When it started, as a text that never names another process, even after a reboot. Undefined for a process that has ended. */
  startOf(pid: number): string | undefined;
  /** The file of its program, empty when the system does not tell. */
  pathOf(pid: number): string;
  /** Bytes it needs, swapped or compressed memory included. 0 for a process that has ended. */
  memoryOf(pid: number): number;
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
   * and the heat still put it to sleep. Does nothing where the system has no tool for it: Linux, and Windows until
   * the containers stage, which holds `SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)` in the wrapper
   * itself, for as long as it lives.
   */
  keepAwake(pid: number): void;
}
