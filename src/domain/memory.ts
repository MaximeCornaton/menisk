import { BYTES_PER_GB } from "./units.ts";

/** What a system says of the memory of one process: three facts, told apart in its adapter and nowhere else. */
export type ProcessMemory =
  /** Bytes it needs, swapped or compressed memory included. */
  | { kind: "told"; bytes: number }
  /** It has ended, a zombie included: it needs nothing. */
  | { kind: "ended" }
  /** It lives and the system does not tell: it needs something, never 0. */
  | { kind: "untold" };

/** The memory of some processes. */
export interface JobMemory {
  /** GB of those that are told. */
  gb: number;
  /** Whether all of them are: else they need `gb` at least, how much more is not known. */
  complete: boolean;
}

/** The decimals a figure in GB is shown with. */
export const GB_DECIMALS = 1;

const SHOWN_STEPS = 10 ** GB_DECIMALS;

/** The figure a person reads for `gb`: the one rounding, of what is shown and of what is compared. */
export const asRead = (gb: number): number => Math.round(gb * SHOWN_STEPS) / SHOWN_STEPS;

/** Whether `gb` reads higher than `than`: two figures that are shown alike do not contradict each other. */
export const readsHigher = (gb: number, than: number): boolean => asRead(gb) > asRead(than);

/** Whether a figure tells anything: a minimum that would read 0 does not, and is never "takes nothing". */
export const tells = ({ gb, complete }: JobMemory): boolean => complete || readsHigher(gb, 0);

/** The one sum of GB. */
export const gbOf = (those: readonly { gb: number }[]): number =>
  those.reduce((sum, one) => sum + one.gb, 0);

/** The memory of all of them together. */
export const together = (memories: readonly JobMemory[]): JobMemory => ({
  gb: gbOf(memories),
  complete: memories.every((one) => one.complete),
});

/** What processes hold now, as `status` tells it. */
export interface Used {
  /** GB of those the system tells of; null when it tells of none. */
  used: number | null;
  /** Whether `used` is all of it: else it is a minimum. */
  usedComplete: boolean;
}

/** The memory a `Used` tells; undefined when it tells none. */
export const toldOf = ({ used, usedComplete }: Used): JobMemory | undefined =>
  used === null ? undefined : { gb: used, complete: usedComplete };

/** The memory of those that have a figure. */
export const usedTogether = (those: readonly Used[]): JobMemory =>
  together(those.flatMap((one) => toldOf(one) ?? []));

/** GB that running jobs have reserved: what each is expected to need, the figure `serve` counts them at. */
export const reservedBy = (running: readonly { estimate: number }[]): number =>
  running.reduce((sum, job) => sum + job.estimate, 0);

/** The one sum of the memory of processes, those of a container as those of a tree. */
export const memoryOfProcesses = (
  pids: readonly number[],
  memoryOf: (pid: number) => ProcessMemory,
): JobMemory =>
  together(
    pids.map((pid) => {
      const memory = memoryOf(pid);
      const gb = memory.kind === "told" ? memory.bytes / BYTES_PER_GB : 0;
      return { gb, complete: memory.kind !== "untold" };
    }),
  );
