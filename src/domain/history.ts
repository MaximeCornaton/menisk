import { LANES, type Lane } from "./queue.ts";

/** Milliseconds a finished job is remembered: enough to compare the days of a week. */
export const HISTORY_LIFE = 7 * 24 * 3_600_000;
/** The runs of a command that tell its usual time. */
export const USUAL_RUNS = 10;

/** `kept` is a command not run because a pass answered it. */
export type Outcome = "passed" | "failed" | "time limit" | "stopped" | "kept";

export interface Finished {
  class: string;
  /** The lane the command would have taken. */
  lane: Lane;
  outcome: Outcome;
  /**
   * Awake milliseconds from its arrival to its start, or to the answer of the pass (which may wait for another run).
   * Null for a row that an older menisk wrote, which measured the sleep of the machine too: its times are not known.
   */
  waited: number | null;
  /** Awake milliseconds of run time. For `kept`, what this command usually takes; null if unknown. */
  ran: number | null;
  /** GB, null for `kept` and for a job that ended before its first measure. */
  peak: number | null;
  /** GB the queue expected it to need. */
  estimate: number;
}

/** Milliseconds between two readings of a clock that may have been set back: never below 0. */
export const elapsed = (from: number, to: number) => Math.max(0, to - from);

/** A peak of 0 is a command that ended before its first measure: it has shown nothing. */
export const measured = (peak: number) => (peak > 0 ? peak : null);

export function outcomeOf(
  result:
    | { end: "exited"; exitCode: number }
    | { end: "too long" }
    | { end: "stopped" }
    | { end: "unwatched" },
): Outcome {
  if (result.end === "exited") return result.exitCode === 0 ? "passed" : "failed";
  return result.end === "too long" ? "time limit" : "stopped";
}

/** The facts of one lane or one class. */
export interface Digest {
  /** Rows with no awake time, which are counted below but are in none of the times. */
  older: number;
  /** Commands that ran. */
  runs: number;
  /** Commands not run because a pass answered. */
  kept: number;
  /** Milliseconds of run time the passes saved, for the commands whose usual time is known. */
  saved: number;
  /** Milliseconds passes waited for the run of the same check they follow. */
  keptWaited: { median: number; ninetieth: number };
  waited: { median: number; ninetieth: number };
  ran: { median: number };
  /** GB. */
  peak: { median: number; largest: number };
  estimate: { median: number };
  /** Runs that needed more than the queue expected. */
  under: number;
}

export interface Day {
  total: Digest;
  lanes: ({ lane: Lane } & Digest)[];
  classes: ({ class: string } & Digest)[];
}

export function summarize(finished: readonly Finished[]): Day {
  const classes = [...new Set(finished.map((job) => job.class))]
    .map((name) => ({ class: name, ...digest(finished.filter((job) => job.class === name)) }))
    .sort((a, b) => b.runs + b.kept - (a.runs + a.kept) || a.class.localeCompare(b.class));
  const lanes = LANES.map((lane) => ({
    lane,
    ...digest(finished.filter((job) => job.lane === lane)),
  }));
  return { total: digest(finished), lanes, classes };
}

/** A row with its times: the others were written before the awake clock, and are left out of every time. */
type Timed = Finished & { waited: number };
const isTimed = (job: Finished): job is Timed => job.waited !== null;

function digest(finished: readonly Finished[]): Digest {
  const ended = finished.filter((job) => job.outcome !== "kept");
  const kept = finished.filter((job) => job.outcome === "kept");
  const timedEnded = ended.filter(isTimed);
  const timedKept = kept.filter(isTimed);
  const measured = ended.filter((job) => job.outcome !== "stopped" && job.peak !== null);
  const peaks = measured.map((job) => job.peak ?? 0);
  return {
    older: finished.length - timedEnded.length - timedKept.length,
    runs: ended.length,
    kept: kept.length,
    saved: sum(timedKept.map((job) => job.ran ?? 0)),
    keptWaited: {
      median: percentile(
        timedKept.map((job) => job.waited),
        50,
      ),
      ninetieth: percentile(
        timedKept.map((job) => job.waited),
        90,
      ),
    },
    waited: {
      median: percentile(
        timedEnded.map((job) => job.waited),
        50,
      ),
      ninetieth: percentile(
        timedEnded.map((job) => job.waited),
        90,
      ),
    },
    ran: {
      median: percentile(
        timedEnded.map((job) => job.ran ?? 0),
        50,
      ),
    },
    peak: { median: percentile(peaks, 50), largest: Math.max(0, ...peaks) },
    estimate: {
      median: percentile(
        measured.map((job) => job.estimate),
        50,
      ),
    },
    under: measured.filter((job) => (job.peak ?? 0) > job.estimate).length,
  };
}

/** The usual value of a command: the median of its last passes. */
export function usual(values: readonly number[]): number | null {
  return values.length === 0 ? null : percentile(values, 50);
}

/** The smallest value that `share` percent of the values do not exceed; 0 when there is none. */
export function percentile(values: readonly number[], share: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((share / 100) * sorted.length) - 1)] ?? 0;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
