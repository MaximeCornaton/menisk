import { isList, isObject, parseJson } from "../src/domain/json.ts";

/** One command of one agent. Times in seconds from the start of the run. */
export interface Asked {
  agent: number;
  project: string;
  command: string;
  small: boolean;
  asked: number;
  ended: number;
  /** Attempts that did not end well before the one that did, or all of them. */
  lost: number;
  ok: boolean;
}

/** What one contender did with the commands of the agents, once. */
export interface Outcome {
  contender: string;
  os: string;
  case: string;
  round: number;
  /** From the start of the run to the last command done. */
  total: number;
  /** Asked to done, of the commands an agent waits for. */
  smallMedian: number;
  smallWorst: number;
  largeMedian: number;
  peakGib: number;
  swappedGib: number;
  oomKills: number | null;
  /** Attempts that did not end well: each was asked again. */
  lost: number;
  /** Commands still not done when they were given up. */
  unfinished: number;
  commands: Asked[];
}

const isOutcome = (value: unknown): value is Outcome =>
  isObject(value) &&
  typeof value.contender === "string" &&
  typeof value.os === "string" &&
  typeof value.case === "string" &&
  isList(value.commands) &&
  [
    "round",
    "total",
    "smallMedian",
    "smallWorst",
    "largeMedian",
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
