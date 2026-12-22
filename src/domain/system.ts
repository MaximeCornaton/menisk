import type { Containers } from "./container.ts";
import type { Hardware } from "./machine.ts";
import type { Pressure } from "./queue.ts";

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
  containers: Containers;
  /**
   * Keeps the machine from sleeping for being idle until this process ends, and only that: the lid, a low battery
   * and the heat still put it to sleep. Linux does nothing: its tool is not validated on a real desktop yet.
   */
  keepAwake(pid: number): void;
}
