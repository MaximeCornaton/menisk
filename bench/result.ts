import { isList, isObject, parseJson } from "../src/domain/json.ts";

/** What one contender did with the jobs of one scenario, once. Times in seconds. */
export interface Outcome {
  scenario: string;
  contender: string;
  seed: number;
  /** From the first arrival asked to the last job done. */
  total: number;
  /** Arrival to end of a job a person waits for: its median and its worst. */
  smallMedian: number;
  smallWorst: number;
  peakGib: number;
  swappedGib: number;
  oomKills: number | null;
  /** Attempts that did not end well: each was asked again. */
  lost: number;
  /** Jobs still not done when the run was given up. */
  unfinished: number;
}

const isOutcome = (value: unknown): value is Outcome =>
  isObject(value) &&
  typeof value.scenario === "string" &&
  typeof value.contender === "string" &&
  [
    "seed",
    "total",
    "smallMedian",
    "smallWorst",
    "peakGib",
    "swappedGib",
    "lost",
    "unfinished",
  ].every((name) => typeof value[name] === "number");

export function outcomesOf(text: string): Outcome[] {
  const read = parseJson(text);
  if (!isList(read) || !read.every(isOutcome)) throw new Error("not a list of outcomes");
  return read;
}
