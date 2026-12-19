import { NoAnswer } from "../adapters/no-answer.ts";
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
 * watches it any more. A signal asked for is first given to the command, which has a moment to answer it as
 * it would have to the caller: a stop that follows at once makes a shell lose the first signal. Then all
 * of it is stopped. It always returns, even when the command never ends.
 */
export async function supervise(
  command: Running,
  limit: number,
  stopped: Promise<NodeJS.Signals>,
  { answer, grace, lastWait } = PATIENCE,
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
      if (asked.signal) {
        command.forward(asked.signal);
        await within(answer, command.exited);
      }
      await endOf(command, grace, say);
      await within(lastWait, command.exited);
    }
    return { ...end, peak };
  } finally {
    clearInterval(sampling);
    command.detach();
  }
}

/** Stops all of it; when the processes cannot be listed, its own group is what is stopped, and it is said. */
async function endOf(command: Running, grace: number, say: (text: string) => void) {
  try {
    await command.stop(grace);
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    say(
      `the processes of the job cannot be listed (${error.message}), so only its own group was stopped`,
    );
    await command.stopGroup(grace);
  }
}
