import type { Reading } from "./awake.ts";
import type { Runaway } from "./end.ts";
import type { Pressure } from "./queue.ts";
import { MINUTE } from "./rule.ts";
import { streak } from "./streak.ts";

/**
 * The share of the memory at which the machine kills (the ceiling) above which a command that keeps growing under pressure is a runaway. It is a
 * share of what the system says, not a figure of one machine. The real passes of heavy commands stay well under it.
 */
export const RUNAWAY_SHARE = 1.75;
/** Milliseconds, on the awake clock, a command must stay above that share, under pressure, to be a runaway. */
export const SUSTAINED_FOR = MINUTE;

/** What a command's memory did, kept for the next decision on where the line is. */
export interface Strain {
  /** The longest milliseconds (awake clock) the command was above the memory at which the machine kills, with the pressure not normal. */
  above: number;
  /** The pressure when its memory was at its peak; undefined when that peak was under that ceiling (the pressure is not asked) or the pressure could not be read. */
  pressureAtPeak: Pressure | undefined;
}

export interface WatchOptions {
  /**
   * GB at which the machine kills. Asked once, when the watch is made. Undefined where the system does not tell: the
   * watch then keeps the peak and judges nothing.
   */
  ceiling: () => number | undefined;
  /** The pressure now. Asked once per sample, and only above the ceiling. */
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

/**
 * The one rule of doubt for what the system tells: a fact that cannot be read, by whatever failure, is an unread one.
 * It ends what the command was above, and never stops it.
 */
function unreadWhenItFails<Fact>(read: () => Fact | undefined): Fact | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

export function memoryWatch({
  ceiling,
  pressure,
  share = RUNAWAY_SHARE,
  sustained = SUSTAINED_FOR,
}: WatchOptions): MemoryWatch {
  // Where the machine does not tell its ceiling, nothing is above it.
  const top = unreadWhenItFails(ceiling) ?? Number.POSITIVE_INFINITY;
  const threshold = top * share;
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
      const felt = gb > top ? unreadWhenItFails(pressure) : undefined;
      if (gb > peak) {
        peak = gb;
        pressureAtPeak = felt;
      }
      const at = felt !== undefined && felt !== "normal" ? now() : undefined;
      strained.observe(at);
      const held = sustainedAbove.observe(gb > threshold ? at : undefined);
      return held >= sustained ? { threshold, span: held } : undefined;
    },
    strain: () => ({ above: strained.longest, pressureAtPeak }),
  };
}

/** A watch that judges nothing: where the ceiling of the machine is not known, only the peak is kept. */
export const peakOnly = (): MemoryWatch =>
  memoryWatch({ ceiling: () => undefined, pressure: () => undefined });
