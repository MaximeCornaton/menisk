import type { Reading } from "./awake.ts";
import type { Runaway } from "./end.ts";
import type { Pressure } from "./queue.ts";
import { MINUTE } from "./rule.ts";
import { streak } from "./streak.ts";

/**
 * The share of the machine's memory above which a command that keeps growing under pressure is a runaway. It is a
 * share of what the system says, not a figure of one machine. The real passes of heavy commands stay well under it.
 */
export const RUNAWAY_SHARE = 1.75;
/** Milliseconds, on the awake clock, a command must stay above that share, under pressure, to be a runaway. */
export const SUSTAINED_FOR = MINUTE;

/** What a command's memory did, kept for the next decision on where the line is. */
export interface Strain {
  /** The longest milliseconds (awake clock) the command was above the machine's memory with the pressure not normal. */
  above: number;
  /** The pressure when its memory was at its peak; undefined when that peak was under the machine's memory (the pressure is not asked) or the pressure could not be read. */
  pressureAtPeak: Pressure | undefined;
}

export interface WatchOptions {
  /** GB the machine has; undefined where it does not tell: the watch then keeps the peak and judges nothing. */
  memory: number | undefined;
  /**
   * The pressure now. Asked once per sample, and only above the memory. One that cannot be read, by whatever failure,
   * is an unread pressure: the watch is the one place that says so, and it ends what the command was above.
   */
  pressure: () => Pressure | undefined;
  share?: number;
  sustained?: number;
}

/**
 * Owns what the memory measures of one command show: its peak, how long it strained the machine, and whether it ran
 * away. The rule of a runaway is one pure condition per sample: more than `share` times the memory, with the
 * pressure not normal, for `sustained` milliseconds without a break. A measure or a pressure that is not read
 * breaks it: a doubtful reading never stops a command.
 */
export interface MemoryWatch {
  /** GB, 0 until a measure was read. */
  readonly peak: number;
  /**
   * One measure in GB, undefined when it could not be read. `now` is called only when the sample strains the machine.
   * The facts of the stop once the command is a runaway.
   */
  sample(footprint: number | undefined, now: () => Reading): Runaway | undefined;
  strain(): Strain;
}

function pressureRead(pressure: () => Pressure | undefined): Pressure | undefined {
  try {
    return pressure();
  } catch {
    return undefined;
  }
}

export function memoryWatch({
  memory,
  pressure,
  share = RUNAWAY_SHARE,
  sustained = SUSTAINED_FOR,
}: WatchOptions): MemoryWatch {
  // Where the machine does not tell its memory, nothing is above it.
  const reach = memory ?? Number.POSITIVE_INFINITY;
  const limit = reach * share;
  const strained = streak();
  const sustainedAbove = streak();
  let peak = 0;
  let pressureAtPeak: Pressure | undefined;
  return {
    get peak() {
      return peak;
    },
    sample(footprint, now) {
      // A measure that was not read shows nothing: it is under everything, and ends what it was above.
      const gb = footprint ?? 0;
      const felt = gb > reach ? pressureRead(pressure) : undefined;
      if (gb > peak) {
        peak = gb;
        pressureAtPeak = felt;
      }
      const at = felt !== undefined && felt !== "normal" ? now() : undefined;
      strained.observe(at);
      const held = sustainedAbove.observe(gb > limit ? at : undefined);
      return held >= sustained ? { limit, span: held } : undefined;
    },
    strain: () => ({ above: strained.longest, pressureAtPeak }),
  };
}

/** A watch that judges nothing: where the machine's memory is not known, only the peak is kept. */
export const unwatched = (): MemoryWatch =>
  memoryWatch({ memory: undefined, pressure: () => undefined });
