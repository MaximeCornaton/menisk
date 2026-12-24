import type { StopSteps } from "./end-of-place.ts";

/** What one look of a stop found. */
export interface Look<Held> {
  held: readonly Held[];
  /**
   * False when the processes could not be listed: `held` is then only what the stop could find without the list, so
   * nothing says that the rest has ended.
   */
  listed: boolean;
}

/**
 * What a stop needs to know of what it ends. One kind of job is one implementation: it says how the job is looked at
 * and signalled, and the ladder of `adapters/stop.ts` says when. Nothing else calls `ask` or `force`.
 */
export interface Steps<Held> {
  /** What the job holds now. */
  look(): Look<Held>;
  /** Asks what was looked at to end. */
  ask(held: readonly Held[]): void;
  /** Forces what was looked at to end. */
  force(held: readonly Held[]): void;
  /** Writes down the stop as it stands, after a look and before the signal made from it (see `StopLog`). */
  keep(stop: StopSteps): void;
  /** Whether what was looked at is still to wait for; by default, anything held. */
  left?(held: readonly Held[]): boolean;
}

/** A process of a container, as a stop signals it: by its group, or alone when the system does not tell it. */
export interface Inside {
  pid: number;
  group: number | undefined;
}
