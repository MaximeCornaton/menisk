import { duration, isMeasured, type Span } from "./awake.ts";
import { describesNothing } from "./default-rules.ts";
import type { End } from "./end.ts";
import { succeeded } from "./exit-codes.ts";
import { LANES, type Lane } from "./queue.ts";
import { DAY, HOUR } from "./units.ts";

/** Milliseconds a finished job is read: enough to compare the days of a week. */
export const HISTORY_LIFE = 7 * DAY;
/** The runs of a command that tell its usual time. */
export const USUAL_RUNS = 10;

/** `kept` is a command not run because a pass answered it. */
export type Outcome = "passed" | "failed" | "time limit" | "stopped" | "runaway" | "kept";

/**
 * Whether the peak of a run of this outcome teaches something of its command: the estimate learns from it and the
 * peak figures count it. A run that was stopped or ran away shows a peak that is not a need (the guard's own
 * threshold sets it).
 */
const TEACHES: Record<Outcome, boolean> = {
  passed: true,
  failed: true,
  "time limit": true,
  stopped: false,
  runaway: false,
  kept: false,
};

/** The peak of a job that ended by itself, or at its limit, teaches. */
export const teaches = (result: End) => TEACHES[outcomeOf(result)];

export interface Finished {
  class: string;
  /** The lane the command would have taken. */
  lane: Lane;
  outcome: Outcome;
  /**
   * From its arrival to its start, or to the answer of the pass (which may wait for another run). `duration` tells
   * the milliseconds: awake time when the row has it, the calendar otherwise (a row an older menisk wrote, or one
   * written where the awake clock cannot be read), which counts the sleep of the machine too.
   */
  waited: Span;
  /** Run time, as `waited`. For `kept`, what this command usually takes; null if unknown. */
  ran: Span | null;
  /** GB, null for `kept` and for a job that ended before its first measure. */
  peak: number | null;
  /** GB the queue expected it to need. */
  estimate: number;
}

/** Whether a time shown for a row came from the calendar: the row counts the sleep of the machine. */
export const countsSleep = (job: Finished) =>
  !isMeasured(job.waited) || (job.ran !== null && !isMeasured(job.ran));

/** A peak of 0 is a command of which no memory was seen, as one that ended before its first measure: it shows nothing. */
export const seenPeak = (peak: number) => (peak > 0 ? peak : null);

/** Milliseconds a row says it ran, 0 when it says nothing. */
const ranFor = (job: Finished) => (job.ran ? duration(job.ran) : 0);

/**
 * GB.h a run held: the memory booked for it, for as long as it ran. A stopped run held it too. A command answered
 * by a pass did not run: the time of its row is that of another run.
 */
export const memoryHeld = (job: Finished) =>
  job.outcome === "kept" ? 0 : (job.estimate * ranFor(job)) / HOUR;

const ENDED_AS: Record<Exclude<End["end"], "exited">, Outcome> = {
  "too long": "time limit",
  stopped: "stopped",
  unwatched: "stopped",
  runaway: "runaway",
};

export function outcomeOf(result: End): Outcome {
  if (result.end === "exited") return succeeded(result.status.status) ? "passed" : "failed";
  return ENDED_AS[result.end];
}

/** The facts of one lane or one class. */
export interface Digest {
  /** Rows with a time that counts the sleep of the machine (`countsSleep`): they are in the counts and the times. */
  older: number;
  /** Commands that ran. */
  runs: number;
  /** GB.h held by the runs (`memoryHeld`). */
  held: number;
  /** Commands not run because a pass answered. */
  kept: number;
  /** Milliseconds of machine time the passes saved (the usual run time), for the commands whose usual time is known. */
  saved: number;
  /** Milliseconds passes waited for the run of the same check they follow. */
  keptWaited: { median: number; ninetieth: number };
  /** `total` adds up the waits of the runs, which can be side by side: it is no stretch of anyone's day. */
  waited: { total: number; median: number; ninetieth: number };
  /** `total` adds up the run times, as `waited` does the waits. */
  ran: { total: number; median: number };
  /** GB of the runs that were measured, null when none was. */
  peak: { median: number | null; largest: number | null };
  estimate: { median: number | null };
  /** Runs whose peak teaches what they need (`TEACHES`) and was read: the runs that `peak`, `estimate` and `under` are of. */
  measured: number;
  /** Of the `measured` runs, those seen above what the queue expected. */
  under: number;
  /** Runs that ran away: they are not in `measured`, their peak being what the guard let them take. */
  ranAway: number;
}

export interface Day {
  total: Digest;
  lanes: ({ lane: Lane } & Digest)[];
  classes: ({ class: string } & Digest)[];
}

/** How many times what the next class held the commands no rule describes hold when they lead by far. */
const LEADS_BY_FAR = 2;

/** Whether the commands no rule describes held far more than any class of a rule: `classes` as a `Day` lists them. */
export function unnamedLeads([first, next]: Day["classes"]): boolean {
  if (first === undefined || !describesNothing(first)) return false;
  return first.held > 0 && first.held >= LEADS_BY_FAR * (next?.held ?? 0);
}

export function summarize(finished: readonly Finished[]): Day {
  const classes = [...new Set(finished.map((job) => job.class))]
    .map((name) => ({ class: name, ...digest(finished.filter((job) => job.class === name)) }))
    .sort((a, b) => b.held - a.held || a.class.localeCompare(b.class));
  const lanes = LANES.map((lane) => ({
    lane,
    ...digest(finished.filter((job) => job.lane === lane)),
  }));
  return { total: digest(finished), lanes, classes };
}

function digest(finished: readonly Finished[]): Digest {
  const ended = finished.filter((job) => job.outcome !== "kept");
  const kept = finished.filter((job) => job.outcome === "kept");
  const measured = ended.filter((job) => TEACHES[job.outcome] && job.peak !== null);
  const peaks = measured.map((job) => job.peak ?? 0);
  const waits = (jobs: readonly Finished[]) => jobs.map((job) => duration(job.waited));
  const runs = (jobs: readonly Finished[]) => jobs.map(ranFor);
  return {
    older: finished.filter(countsSleep).length,
    runs: ended.length,
    held: sum(finished.map(memoryHeld)),
    kept: kept.length,
    measured: measured.length,
    saved: sum(runs(kept)),
    keptWaited: { median: percentile(waits(kept), 50), ninetieth: percentile(waits(kept), 90) },
    waited: {
      total: sum(waits(ended)),
      median: percentile(waits(ended), 50),
      ninetieth: percentile(waits(ended), 90),
    },
    ran: { total: sum(runs(ended)), median: percentile(runs(ended), 50) },
    peak: { median: medianOf(peaks), largest: peaks.length === 0 ? null : Math.max(...peaks) },
    estimate: { median: medianOf(measured.map((job) => job.estimate)) },
    under: measured.filter((job) => (job.peak ?? 0) > job.estimate).length,
    ranAway: ended.filter((job) => job.outcome === "runaway").length,
  };
}

/** The median of some values, null when there is none. */
export function medianOf(values: readonly number[]): number | null {
  return values.length === 0 ? null : percentile(values, 50);
}

/** The smallest value that `share` percent of the values do not exceed; 0 when there is none. */
export function percentile(values: readonly number[], share: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((share / 100) * sorted.length) - 1)] ?? 0;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
