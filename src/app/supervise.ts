import { type Clock, clock } from "../adapters/clock.ts";
import { within } from "../adapters/within.ts";
import { elapsedHere, type Reading } from "../domain/awake.ts";
import type { Running } from "../domain/container.ts";
import type { End } from "../domain/end.ts";
import { forwardedBefore, PATIENCE } from "../domain/end-of-place.ts";
import type { JobMemory } from "../domain/memory.ts";
import { type MemoryWatch, pauseAfterLook, type Strain } from "../domain/memory-watch.ts";
import type { StopRecord, StopState } from "../domain/stop-record.ts";
import { MINUTE } from "../domain/units.ts";

export type Supervised = End & {
  /** The most memory all of it used, in GB; 0 when it ended before a measure. */
  peak: number;
  /** When it came near that peak (`MemoryWatch.peakedAt`). */
  peakedAt: Reading | undefined;
  /**
   * `Running.processorTime` of a command that Menisk did not stop: one killed from outside has it too. Undefined
   * for any other end: a stop signals all of it at once, so what a parent had not waited for yet is lost, and the
   * figure would be an unknown part.
   */
  processor: number | undefined;
  /** Whether every measure of its memory was read, and complete (`MemoryWatch.complete`). */
  complete: boolean;
  /** What its memory did beyond the peak, for the days that remember it. */
  strain: Strain;
  /** Its stop as it stands, when something of it was still there at the end of it: its place does not end yet. */
  left: StopState | undefined;
};

/** What follows a command: `limit` and `stopped` are required, the rest has its usual value. */
export interface Supervision {
  /** Minutes of awake time. */
  limit: number;
  stopped: Promise<NodeJS.Signals>;
  /** Milliseconds from the ask of a stop until it is forced. */
  grace?: number;
  say?: (text: string) => void;
  at?: Clock;
  /** What the memory measures of the command show, and whether it ran away. */
  watch: MemoryWatch;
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
    grace = PATIENCE.grace,
    say = () => {},
    at = clock,
    watch,
    record,
  }: Supervision,
): Promise<Supervised> {
  const ran = Promise.withResolvers<End>();
  let next: Timer | undefined;
  const started = at.now();
  const look = () => {
    const began = at.now();
    let memory: JobMemory | undefined;
    try {
      memory = command.measure();
    } catch {
      // A missed measure is not a reason to lose the job.
    }
    const runaway = watch.sample(memory, () => at.now());
    if (runaway) ran.resolve({ end: "runaway", ...runaway });
    const ended = at.now();
    next = setTimeout(look, pauseAfterLook(elapsedHere(began, ended), elapsedHere(started, ended)));
  };
  look();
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
    let left: StopState | undefined;
    if (end.end !== "exited") {
      const first = asked.signal && forwardedBefore(asked.signal);
      if (first) command.forward(first);
      left = await command.stop(grace, say, record);
    }
    const why = command.said?.();
    if (why) say(why);
    const processor = end.end === "exited" ? command.processorTime() : undefined;
    const { peak, peakedAt, complete } = watch;
    return { ...end, left, processor, peak, peakedAt, complete, strain: watch.strain() };
  } finally {
    clearTimeout(next);
    command.detach();
  }
}
