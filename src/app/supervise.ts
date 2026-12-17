import { identityOf, memoryOf, processes, stopTree } from "../adapters/processes.ts";
import { PATIENCE } from "../domain/end-of-place.ts";
import { MINUTE } from "../domain/rule.ts";
import { within } from "./within.ts";

const SAMPLE = 250;

type End = { end: "exited"; exitCode: number } | { end: "too long" } | { end: "stopped" };

export type Supervised = End & {
  /** The most memory its whole process tree used, in GB; 0 when it ended before a measure. */
  peak: number;
};

/**
 * Follows a command to its end, or stops its whole process tree at the limit (in minutes) or on
 * request. It always returns, even when the command never ends.
 */
export async function supervise(
  command: Pick<Bun.Subprocess, "pid" | "exited">,
  limit: number,
  stopped: Promise<void>,
  { grace, lastWait } = PATIENCE,
): Promise<Supervised> {
  let peak = 0;
  const measure = () => {
    try {
      peak = Math.max(peak, memoryOf(processes(), command.pid));
    } catch {
      // A missed measure is not a reason to lose the job.
    }
  };
  measure();
  const sampling = setInterval(measure, SAMPLE);
  try {
    const ends = Promise.race<End>([
      command.exited.then((exitCode) => ({ end: "exited", exitCode })),
      stopped.then(() => ({ end: "stopped" })),
    ]);
    const end = (await within(limit * MINUTE, ends)) ?? { end: "too long" };
    if (end.end !== "exited") {
      const root = identityOf(command.pid);
      if (root) await stopTree(root, grace);
      await within(lastWait, command.exited);
    }
    return { ...end, peak };
  } finally {
    clearInterval(sampling);
  }
}
