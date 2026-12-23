import type { PassedThrough } from "./exits.ts";

/** What a runaway shows of itself, for the line that says why it was stopped. */
export interface Runaway {
  /** GB it stayed above: the share of the memory at which the machine kills. */
  threshold: number;
  /** Milliseconds it stayed above, on the awake clock. */
  span: number;
}

/** How a command ended: the one home of the kinds of end. Every mapping over them is exhaustive. */
export type End =
  | { end: "exited"; status: PassedThrough }
  | { end: "too long" }
  | { end: "stopped" }
  // Its container lost the process that told its end: the command was stopped, not seen to end.
  | { end: "unwatched" }
  // It used far more than the memory at which the machine kills, for long, while the system was under pressure: it was stopped.
  | ({ end: "runaway" } & Runaway);
