import type { Reading } from "./awake.ts";
import type { Runaway } from "./end.ts";
import type { JobMemory } from "./memory.ts";
import type { Pressure } from "./queue.ts";
import { streak } from "./streak.ts";
import { MINUTE } from "./units.ts";

/**
 * The share of the memory at which the machine kills (the ceiling) above which a command that keeps growing under pressure is a runaway. It is a
 * share of what the system says, not a figure of one machine. The real passes of heavy commands stay well under it.
 */
export const RUNAWAY_SHARE = 1.75;
/** Milliseconds, on the awake clock, a command must stay above that share, under pressure, to be a runaway. */
export const SUSTAINED_FOR = MINUTE;
/** How many times the memory that dates the peak a look must see to date it anew: a page more on a level stretch does not. */
const DATES_ANEW = 1.1;

/** Milliseconds between two looks at the memory of a command, at least. */
export const SHORTEST_PAUSE = 250;
/** Milliseconds between two looks, at most: what a command needs is still seen, and so is a runaway. */
export const LONGEST_PAUSE = 2_000;
/** The part of the time that looks may take, once a command has run for long enough to be looked at less. */
const SHARE_OF_LOOKS = 1 / 50;
/** The part of the time it has run that may pass unseen: a command that ends early has shown most of what it needs. */
const SHARE_UNSEEN = 1 / 8;

/**
 * The pause after a look that took `took` milliseconds, at a command that has run for `ran`. On Linux a look walks the
 * memory of each process and holds it meanwhile: the more a command holds, the more a look slows it. But one that
 * started a moment ago may end a moment later, and what is not seen of it is booked too low the next time.
 */
export const pauseAfterLook = (took: number, ran: number): number =>
  Math.min(
    LONGEST_PAUSE,
    Math.max(SHORTEST_PAUSE, Math.min(took / SHARE_OF_LOOKS, ran * SHARE_UNSEEN)),
  );

/** What a command's memory did, kept for the next decision on where the line is. */
export interface Strain {
  /** The longest milliseconds (awake clock) the command was above the memory at which the machine kills, with the pressure not normal. */
  above: number;
  /** The pressure when its memory was at its peak; undefined when that peak was under that ceiling (the pressure is not asked) or the pressure could not be read. */
  pressureAtPeak: Pressure | undefined;
}

export interface WatchOptions {
  /**
   * GB at which the machine kills. Asked once, when the watch is made. It throws, or gives undefined, where the system
   * does not tell: an unknown ceiling means nothing is judged, the watch only keeps the peak.
   */
  ceiling: () => number | undefined;
  /**
   * The pressure now. Asked once when the watch is made, then once per sample above the ceiling. It gives undefined
   * where the system never tells it, so that nothing is judged, and throws where it does not this time: an unknown
   * pressure ends the span above the ceiling.
   */
  pressure: () => Pressure | undefined;
  share?: number;
  sustained?: number;
}

/**
 * Owns what the memory measures of one command show: its peak, whether all of it was told, how long it strained the
 * machine, and whether it ran away. The rule of a runaway is one pure condition per sample: more than `share` times
 * the memory, with the pressure not normal, for `sustained` milliseconds without a break. A measure or a pressure
 * that is not read breaks it: a doubtful reading never stops a command.
 */
export interface MemoryWatch {
  /** The greatest `gb` of the sums read, 0 until one is: what is seen is there, whatever is not told. */
  readonly peak: number;
  /** The clock at a look that saw at least `peak / DATES_ANEW`; undefined while no look saw any memory. */
  readonly peakedAt: Reading | undefined;
  /**
   * Whether every measure was read and its sum complete, not only that of the peak: what was not told may have
   * needed more at another moment than the one the peak was seen at.
   */
  readonly complete: boolean;
  /** Whether the ceiling was read and the pressure can be: without both the watch judges nothing. */
  readonly guarded: boolean;
  /**
   * One sum of its memory, undefined when it could not be read. `now` is called once at most, and only for a sum
   * that dates the peak or one that strains the machine.
   * The facts of the stop once the command is a runaway.
   */
  sample(memory: JobMemory | undefined, now: () => Reading): Runaway | undefined;
  strain(): Strain;
}

/**
 * The one rule of doubt for what the system tells: a fact that cannot be read, by whatever failure, is unknown. What an
 * unknown fact does is said by each option of the watch; none of them ever stops a command.
 */
function unreadWhenItFails<Fact>(read: () => Fact | undefined): Fact | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** Whether a fact can be told: a failure is of this time only, `undefined` is for good. */
function canBeTold<Fact>(read: () => Fact | undefined): boolean {
  try {
    return read() !== undefined;
  } catch {
    return true;
  }
}

export function memoryWatch({
  ceiling,
  pressure,
  share = RUNAWAY_SHARE,
  sustained = SUSTAINED_FOR,
}: WatchOptions): MemoryWatch {
  const known = unreadWhenItFails(ceiling);
  // Where the machine does not tell its ceiling, nothing is above it.
  const ceilingGb = known ?? Number.POSITIVE_INFINITY;
  const threshold = ceilingGb * share;
  const strained = streak();
  const sustainedAbove = streak();
  let peak = 0;
  /** GB seen at `peakedAt`. */
  let dated = 0;
  let peakedAt: Reading | undefined;
  let complete = true;
  let pressureAtPeak: Pressure | undefined;
  return {
    get peak() {
      return peak;
    },
    get peakedAt() {
      return peakedAt;
    },
    get complete() {
      return complete;
    },
    guarded: known !== undefined && canBeTold(pressure),
    sample(memory, now) {
      // A measure that was not read shows nothing: it is under everything, and ends what it was above.
      const gb = memory?.gb ?? 0;
      if (!memory?.complete) complete = false;
      const felt = gb > ceilingGb ? unreadWhenItFails(pressure) : undefined;
      const dates = gb > dated * DATES_ANEW;
      const strains = felt !== undefined && felt !== "normal";
      // One reading for both facts, so that they speak of the same instant.
      const read = dates || strains ? now() : undefined;
      if (dates) {
        dated = gb;
        peakedAt = read;
      }
      if (gb > peak) {
        peak = gb;
        pressureAtPeak = felt;
      }
      const at = strains ? read : undefined;
      strained.observe(at);
      const held = sustainedAbove.observe(gb > threshold ? at : undefined);
      return held >= sustained ? { threshold, span: held } : undefined;
    },
    strain: () => ({ above: strained.longest, pressureAtPeak }),
  };
}
