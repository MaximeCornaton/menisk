import { within } from "../adapters/within.ts";
import type { Running } from "../domain/container.ts";
import { PATIENCE } from "../domain/end-of-place.ts";
import { MINUTE } from "../domain/rule.ts";

const SAMPLE = 250;

type End =
  | { end: "exited"; exitCode: number }
  | { end: "too long" }
  | { end: "stopped" }
  // Its container lost the process that told its end: the command was stopped, not seen to end.
  | { end: "unwatched" };

export type Supervised = End & {
  /** The most memory all of it used, in GB; 0 when it ended before a measure. */
  peak: number;
};

/**
 * Follows a command to its end, or stops all of it at the limit (in minutes), on request, or when nobody
 * watches it any more. A signal asked for is first given to the command, then it is stopped: it answers
 * as it would have to the caller, and is the one request to end it gets: the stop asks only what has not been asked.
 * It always returns, even when the command never ends.
 */
export async function supervise(
  command: Running,
  limit: number,
  stopped: Promise<NodeJS.Signals>,
  { grace, lastWait } = PATIENCE,
  say: (text: string) => void = () => {},
): Promise<Supervised> {
  let peak = 0;
  const measure = () => {
    try {
      peak = Math.max(peak, command.measure());
    } catch {
      // A missed measure is not a reason to lose the job.
    }
  };
  measure();
  const sampling = setInterval(measure, SAMPLE);
  try {
    const asked: { signal?: NodeJS.Signals } = {};
    const ends = Promise.race<End>([
      command.exited.then((exitCode) =>
        exitCode === undefined ? { end: "unwatched" } : { end: "exited", exitCode },
      ),
      stopped.then((signal) => {
        asked.signal = signal;
        return { end: "stopped" };
      }),
    ]);
    const end = (await within(limit * MINUTE, ends)) ?? { end: "too long" };
    if (end.end !== "exited") {
      if (asked.signal) command.forward(asked.signal);
      await command.stop(grace, say);
      await within(lastWait, command.exited);
    }
    return { ...end, peak };
  } finally {
    clearInterval(sampling);
    command.detach();
  }
}
