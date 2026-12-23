import type { Process } from "../../domain/processes.ts";
import type { ProcessLook } from "../../domain/system.ts";

/** What macOS and Linux read of a process, one fact at a time. */
export interface ProcessReads {
  pids(): readonly number[];
  /** Undefined for a process that has ended, even when its parent has not read its exit code yet. */
  parentOf(pid: number): number | undefined;
  startOf(pid: number): string | undefined;
  pathOf(pid: number): string;
  cwdOf(pid: number): string | undefined;
  memoryOf(pid: number): number;
}

/**
 * The look of a system that answers each question when it is asked, the list of the processes apart: that is
 * read once for the look, so that an act that asks it for many jobs lists the machine once.
 */
export function posixLook(reads: ProcessReads): ProcessLook {
  let listed: readonly Process[] | undefined;
  return {
    processes: () => {
      listed ??= reads.pids().flatMap((pid): Process[] => {
        const parent = reads.parentOf(pid);
        return parent === undefined ? [] : [{ pid, parent }];
      });
      return listed;
    },
    startOf: reads.startOf,
    pathOf: reads.pathOf,
    cwdOf: reads.cwdOf,
    memoryOf: reads.memoryOf,
  };
}
