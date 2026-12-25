// The record of waits: a histogram for each act kind, never a log of events. The one home of its shape, of what is
// counted in it and of its file names; the adapter writes it and `scripts/wait-record.ts` reads it through here.

import type { ActName, ActTable, Outcome } from "./acts.ts";
import { isObject, parseJson } from "./json.ts";
import { DAY } from "./units.ts";

/** Whether the waits of an act are recorded: `true`, or the reason why they are not. */
export type Recorded = true | { not: string };

export const isRecorded = ({ recorded }: { recorded: Recorded }): boolean => recorded === true;

/** Bumps with `WAIT_BOUNDS`, never alone: lines of two tables of bounds are never merged. */
export const RECORD_VERSION = 1;

/** The last bound: a served wait above it is only known to be above it. */
export const LARGEST_BOUND = 120_000;

/**
 * Upper bounds of the served waits, in milliseconds, inclusive. They are the keys of a file format, not units: written
 * as the numbers a day file holds.
 */
export const WAIT_BOUNDS = [
  1,
  2,
  5,
  10,
  20,
  50,
  100,
  200,
  500,
  1_000,
  2_000,
  5_000,
  10_000,
  20_000,
  60_000,
  LARGEST_BOUND,
] as const;

/** The bucket of a served wait above the last bound. */
export const OVER = "over";

export type Bucket = (typeof WAIT_BOUNDS)[number] | typeof OVER;

const BUCKETS: readonly Bucket[] = [...WAIT_BOUNDS, OVER];

export interface Counts {
  served: Partial<Record<Bucket, number>>;
  gaveUp: number;
}

/** What was counted of one act on one day under one budget: one line of a day file. */
export interface HistogramLine extends Counts {
  act: ActName;
  /** The UTC day number on which the acts ended. */
  day: number;
  /** Milliseconds the act was allowed to wait, as it ran: what "gave up" means. */
  budget: number;
}

/** Where the counts of a process go. It returns nothing, throws nothing and writes nothing on a stream. */
export interface WaitRecord {
  add(lines: readonly HistogramLine[]): void;
}

/** The record of a process that keeps none. */
export const NO_RECORD: WaitRecord = Object.freeze({ add() {} });

const FOLDER_PREFIX = "waits-";

export const WAIT_RECORD_FOLDER = `${FOLDER_PREFIX}${RECORD_VERSION}`;

/** Days kept, the one of the write included. */
export const RECORD_DAYS = 7;

export const RECORD_FILE_BYTES = 16_777_216;

/** A day file of this size takes no more lines: the adapter leaves it, the script says so. */
export const isFull = (bytes: number): boolean => bytes >= RECORD_FILE_BYTES;

/** Milliseconds of a process after which an act that ends writes what was counted. */
export const FLUSH_EVERY = 600_000;

export const dayOf = (at: number): number => Math.floor(at / DAY);

/** The bucket of a served wait. The one place that rounds: a wait is a fraction when the awake clock is unread. */
export function bucketOf(waited: number): Bucket {
  const rounded = Math.round(waited);
  return WAIT_BOUNDS.find((bound) => rounded <= bound) ?? OVER;
}

const addTo = (served: Counts["served"], bucket: Bucket, count: number) => {
  served[bucket] = (served[bucket] ?? 0) + count;
};

/** The counts of one process, one line for each act, day and budget, emptied when they are written. */
export class Tally {
  readonly #lines = new Map<string, HistogramLine>();

  count(act: ActName, day: number, budget: number, outcome: Outcome, waited: number): void {
    const key = `${act} ${day} ${budget}`;
    const line = this.#lines.get(key) ?? { act, day, budget, served: {}, gaveUp: 0 };
    this.#lines.set(key, line);
    if (outcome === "gave-up") line.gaveUp += 1;
    else addTo(line.served, bucketOf(waited), 1);
  }

  drain(): HistogramLine[] {
    const lines = [...this.#lines.values()];
    this.#lines.clear();
    return lines;
  }
}

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/**
 * The text of a line, its fields picked, so that nothing else a caller's object holds is written. What they hold is
 * checked by `decodeLine`, which reads what anyone may have written.
 */
export function encodeLine({ act, day, budget, served, gaveUp }: HistogramLine): string {
  return `${JSON.stringify({ act, day, budget, served, gaveUp })}\n`;
}

const isAct = (table: ActTable, name: string): name is ActName => Object.hasOwn(table, name);

/** A line read back, undefined when it is torn or not one of this record. A key it does not know is ignored. */
export function decodeLine(text: string, table: ActTable): HistogramLine | undefined {
  let value: unknown;
  try {
    value = parseJson(text);
  } catch {
    return undefined;
  }
  if (!isObject(value)) return undefined;
  const { act, day, budget, served, gaveUp } = value;
  if (typeof act !== "string" || !isAct(table, act) || !isRecorded(table[act])) return undefined;
  if (!isCount(day) || !isCount(budget) || !isCount(gaveUp) || !isObject(served)) return undefined;
  const counts: Counts["served"] = {};
  for (const [key, count] of Object.entries(served)) {
    const bucket = BUCKETS.find((one) => String(one) === key);
    if (bucket === undefined || !isCount(count)) return undefined;
    counts[bucket] = count;
  }
  return { act, day, budget, served: counts, gaveUp };
}

export const fileOf = ({ day, act }: Pick<HistogramLine, "day" | "act">): string =>
  `${day}.${act}.jsonl`;

const DAY_FILE = /^(\d+)\.[A-Za-z]+\.jsonl$/;

/** The names that are day files, with their day. Any other name is foreign and never touched. */
function dayFiles(names: readonly string[]): { name: string; day: number }[] {
  return names.flatMap((name) => {
    const day = DAY_FILE.exec(name)?.[1];
    return day === undefined ? [] : [{ name, day: Number(day) }];
  });
}

/**
 * The day files the record holds no more: those of any day but the `RECORD_DAYS` newest that are there. No clock
 * enters it: a write removes at most one day for each day it writes, whatever the clocks did.
 */
export function expiredFiles(names: readonly string[]): string[] {
  const dated = dayFiles(names);
  const newest = [...new Set(dated.map(({ day }) => day))].sort((a, b) => b - a);
  const held = new Set(newest.slice(0, RECORD_DAYS));
  return dated.filter(({ day }) => !held.has(day)).map(({ name }) => name);
}

/**
 * What a reader who knows the date finds: the day files of the `days` calendar days that end on `today`, and those
 * dated after it, each of whose days holds a place of the record until a person removes it.
 */
export function filesAsOf(
  names: readonly string[],
  today: number,
  days: number,
): { within: string[]; ahead: string[] } {
  const dated = dayFiles(names);
  const named = (keep: (day: number) => boolean) =>
    dated.filter(({ day }) => keep(day)).map(({ name }) => name);
  return {
    within: named((day) => day > today - days && day <= today),
    ahead: named((day) => day > today),
  };
}

const VERSION_FOLDER = new RegExp(`^${FOLDER_PREFIX}(\\d+)$`);

/** The folders of an older version of the record, which no one reads again. */
export const outdatedFolders = (names: readonly string[]): string[] =>
  names.filter((name) => Number(VERSION_FOLDER.exec(name)?.[1]) < RECORD_VERSION);

/** The counts of the lines of each act and budget, whatever their day. */
export function mergedByBudget(
  lines: readonly HistogramLine[],
): (Counts & Pick<HistogramLine, "act" | "budget">)[] {
  const groups = new Map<string, Counts & Pick<HistogramLine, "act" | "budget">>();
  for (const { act, budget, served, gaveUp } of lines) {
    const key = `${act} ${budget}`;
    const group = groups.get(key) ?? { act, budget, served: {}, gaveUp: 0 };
    groups.set(key, group);
    group.gaveUp += gaveUp;
    for (const bucket of BUCKETS) {
      const count = served[bucket];
      if (count !== undefined) addTo(group.served, bucket, count);
    }
  }
  return [...groups.values()].sort((a, b) => a.act.localeCompare(b.act) || a.budget - b.budget);
}

export const servedOf = ({ served }: Counts): number =>
  BUCKETS.reduce((sum, bucket) => sum + (served[bucket] ?? 0), 0);

export const countedOf = (counts: Counts): number => servedOf(counts) + counts.gaveUp;

export type Quantile =
  | { kind: "within"; bound: number }
  | { kind: "above"; bound: number }
  | { kind: "at-least-budget" };

/**
 * The bound that `percent` of the acts do not exceed, undefined when none was counted. The acts that gave up are the
 * top of the distribution: each waited at least as long as its whole budget.
 */
export function quantileOf(counts: Counts, percent: number): Quantile | undefined {
  const total = countedOf(counts);
  if (total === 0) return undefined;
  const rank = Math.ceil((percent * total) / 100);
  let seen = 0;
  for (const bound of WAIT_BOUNDS) {
    seen += counts.served[bound] ?? 0;
    if (seen >= rank) return { kind: "within", bound };
  }
  return seen + (counts.served[OVER] ?? 0) >= rank
    ? { kind: "above", bound: LARGEST_BOUND }
    : { kind: "at-least-budget" };
}

/** The share of the acts that waited more than `bound`: exact for a bound below the budget of those that gave up. */
export function shareAbove(counts: Counts, bound: (typeof WAIT_BOUNDS)[number]): number {
  const above = BUCKETS.filter((bucket) => bucket === OVER || bucket > bound);
  const served = above.reduce((sum, bucket) => sum + (counts.served[bucket] ?? 0), 0);
  return (served + counts.gaveUp) / countedOf(counts);
}
