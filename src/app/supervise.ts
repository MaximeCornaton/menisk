import { type Clock, clock } from "../adapters/clock.ts";
import { within } from "../adapters/within.ts";
import type { Running } from "../domain/container.ts";
import type { End } from "../domain/end.ts";
import { forwardedBefore, PATIENCE, type Patience } from "../domain/end-of-place.ts";
import { type MemoryWatch, peakOnly, type Strain } from "../domain/memory-watch.ts";
import { MINUTE } from "../domain/rule.ts";
import type { StopRecord } from "../domain/stop-record.ts";

/** Said when the stop of a command ends with something of it still there. */
export const STILL_THERE = "something of it is still there after the stop";

/** Milliseconds between two looks at the memory of a command. */
export const SAMPLE = 250;

export type Supervised = End & {
  /** The most memory all of it used, in GB; 0 when it ended before a measure. */
  peak: number;
  /** What its memory did beyond the peak, for the days that remember it. */
  strain: Strain;
};

/** What follows a command: `limit` and `stopped` are required, the rest has its usual value. */
export interface Supervision {
  /** Minutes of awake time. */
  limit: number;
  stopped: Promise<NodeJS.Signals>;
  patience?: Patience;
  say?: (text: string) => void;
  at?: Clock;
  /** What the memory measures of the command show, and whether it ran away. Without one, only the peak is kept. */
  watch?: MemoryWatch;
  /** Where its stop is written down: its row for a job with a place in the queue, `NO_RECORD` for one without. */
  record: StopRecord;
}

/**
 * Follows a command to its end, or stops all of it at the limit (in minutes of awake time, so a sleep of the machine does not count), on request, when it
 * runs away (`watch`), or when nobody watches it any more. A signal asked for is first given to the command, then it is stopped: it answers
 * as it would have to the caller. A TERM is not given first: the stop gives it, once. It always returns, even when the command never ends.
 */
export async function supervise(
  command: Running,
  {
    limit,
    stopped,
    patience: { grace, lastWait } = PATIENCE,
    say = () => {},
    at = clock,
    watch = peakOnly(),
    record,
  }: Supervision,
): Promise<Supervised> {
  const ran = Promise.withResolvers<End>();
  const measure = () => {
    let footprint: number | undefined;
    try {
      footprint = command.measure();
    } catch {
      // A missed measure is not a reason to lose the job.
    }
    const runaway = watch.sample(footprint, () => at.now());
    if (runaway) ran.resolve({ end: "runaway", ...runaway });
  };
  measure();
  const sampling = setInterval(measure, SAMPLE);
  try {
    const asked: { signal?: NodeJS.Signals } = {};
    const ends = Promise.race<End>([
      command.exited.then((status) =>
        status === undefined ? { end: "unwatched" } : { end: "exited", status },
      ),
      stopped.then((signal) => {
        asked.signal = signal;
        return { end: "stopped" };
      }),
      ran.promise,
    ]);
    const end = (await within(limit * MINUTE, ends, at)) ?? { end: "too long" };
    if (end.end !== "exited") {
      const first = asked.signal && forwardedBefore(asked.signal);
      if (first) command.forward(first);
      if (await command.stop(grace, say, record)) say(STILL_THERE);
      await within(lastWait, command.exited, at);
    }
    const why = command.said?.();
    if (why) say(why);
    return { ...end, peak: watch.peak, strain: watch.strain() };
  } finally {
    clearInterval(sampling);
    command.detach();
  }
}
