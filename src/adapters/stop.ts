import type { NoAnswer } from "./no-answer.ts";

/** Milliseconds between two looks while a stop waits for what it asked to end. */
export const LOOK_EVERY = 100;

/** What a stop needs to know of what it ends: the one place that lists it, and the one that signals it. */
export interface Steps<Held> {
  /** What the job holds now. */
  look(): readonly Held[];
  send(held: readonly Held[], name: NodeJS.Signals): void;
  /** Whether what was looked at is still to wait for; by default, anything held. */
  left?(held: readonly Held[]): boolean;
}

/**
 * The one stop: asks all of it to end with TERM, looks again every `LOOK_EVERY` ms until nothing is left or
 * `grace` ms are over, then forces what the last look finds. It is the only code that waits for a job to end.
 */
export async function climb<Held>(steps: Steps<Held>, grace: number): Promise<void> {
  const left = steps.left ?? ((held: readonly Held[]) => held.length > 0);
  steps.send(steps.look(), "SIGTERM");
  const deadline = Date.now() + grace;
  while (Date.now() < deadline && left(steps.look())) await Bun.sleep(LOOK_EVERY);
  steps.send(steps.look(), "SIGKILL");
}

/**
 * Gives a signal to a process, or to a group when `target` is negative. One that has ended, or that another user
 * owns (a command behind sudo), is not an error.
 */
export function signalTo(target: number, name: NodeJS.Signals): void {
  try {
    process.kill(target, name);
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    if (code !== "ESRCH" && code !== "EPERM") throw error;
  }
}

/** What a stop says when it could only end part of a job. */
export function unlisted(error: NoAnswer, stopped: string): string {
  return `the processes of the job cannot be listed (${error.message}), so only ${stopped} was stopped`;
}
