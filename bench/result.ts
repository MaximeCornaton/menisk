import { writeFileSync } from "node:fs";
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
  /** Of those, the ones the system ended. */
  killed: number;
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
  /** Held before the first command was asked, and at the most. */
  firstGib: number;
  peakGib: number;
  swappedInGib: number;
  swappedOutGib: number;
  /** Share of the time of the run under memory warning or worse, and under critical. */
  warningShare: number;
  criticalShare: number;
  oomKills: number | null;
  /** Attempts that did not end well: each was asked again. */
  lost: number;
  /** Attempts the system ended. */
  killed: number;
  /** Commands of the plan not done when the run was given up, asked or not. */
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
    "firstGib",
    "peakGib",
    "swappedInGib",
    "swappedOutGib",
    "warningShare",
    "criticalShare",
    "lost",
    "killed",
    "unfinished",
  ].every((name) => typeof value[name] === "number");

/** One job of the matrix: what it measured, and why it does not count if it does not. */
export interface Cell {
  os: string;
  case: string;
  round: number;
  /** Why the round does not count; null once every contender has run. */
  void: string | null;
  outcomes: Outcome[];
}

export const writeCell = (file: string, cell: Cell): void =>
  writeFileSync(file, JSON.stringify(cell));

export function cellOf(text: string): Cell {
  const read = parseJson(text);
  if (
    !isObject(read) ||
    typeof read.os !== "string" ||
    typeof read.case !== "string" ||
    typeof read.round !== "number" ||
    !(read.void === null || typeof read.void === "string") ||
    !isList(read.outcomes) ||
    !read.outcomes.every(isOutcome)
  ) {
    throw new Error("not the result of a cell");
  }
  const { os, round, outcomes } = read;
  return { os, case: read.case, round, void: read.void, outcomes };
}
