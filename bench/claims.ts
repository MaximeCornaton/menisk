// The claims of this benchmark and their lines, written before any result. They are never changed afterwards.
// The question: is Menisk (`balanced`) worth it against no queue, and against a plain limit of 2 commands at once?
import { BALANCED, NOTHING, TWO_AT_ONCE } from "./names.ts";
import type { Outcome } from "./result.ts";
import { median } from "./stats.ts";

/** Under this many counted rounds, nothing is judged. */
const LEAST_ROUNDS = 6;
/** A verdict needs a count of rounds that even odds would reach less often than this (one-sided sign test). */
const CHANCE = 0.05;
/** Two times are the same unless apart by more than this share of the lower one, and more than these seconds. */
const TIME_MARGIN_SHARE = 0.05;
const TIME_MARGIN_SECONDS = 2;
const WARNING_MARGIN = 0.05;
const SWAP_MARGIN_GIB = 1;

/** What is compared, lower being better for every one of them. */
export interface Measure {
  name: string;
  read: (outcome: Outcome) => number;
  /** How far apart two values must be to differ. */
  margin: (mine: number, other: number) => number;
}

const time = (name: string, read: Measure["read"]): Measure => ({
  name,
  read,
  margin: (mine, other) => Math.max(TIME_MARGIN_SECONDS, TIME_MARGIN_SHARE * Math.min(mine, other)),
});

export const MEASURES: readonly Measure[] = [
  // A run that left a command undone never ended its work.
  time("time until all is done", (o) => (o.unfinished > 0 ? Number.POSITIVE_INFINITY : o.total)),
  time("median wait of a small command", (o) => o.smallMedian),
  time("worst wait of a small command", (o) => o.smallWorst),
  time("median wait of a large command", (o) => o.largeMedian),
  { name: "commands lost", read: (o) => o.unfinished + o.killed, margin: () => 0 },
  { name: "time under memory warning", read: (o) => o.warningShare, margin: () => WARNING_MARGIN },
  { name: "swapped out", read: (o) => o.swappedOutGib, margin: () => SWAP_MARGIN_GIB },
];

export const RIVALS: readonly string[] = [NOTHING, TWO_AT_ONCE];

export type Side = "better" | "same" | "worse";

export function sideOf({ read, margin }: Measure, mine: Outcome, other: Outcome): Side {
  const a = read(mine);
  const b = read(other);
  // Two that never ended give a difference that is no number, above no margin: the same.
  if (b - a > margin(a, b)) return "better";
  if (a - b > margin(a, b)) return "worse";
  return "same";
}

/** The least rounds of `rounds`, all one way, that chance alone gives less often than `CHANCE`. */
export function roundsNeeded(rounds: number): number {
  let ways = 1;
  let tail = 0;
  for (let k = rounds; k >= 0; k--) {
    tail += ways / 2 ** rounds;
    if (tail > CHANCE) return k + 1;
    ways = (ways * k) / (rounds - k + 1);
  }
  return 0;
}

export interface Judged {
  measure: string;
  rival: string;
  better: number;
  same: number;
  worse: number;
  /** Menisk over the rival, round by round: median, least and most of the rounds where both are a number above 0. */
  ratios: { median: number; least: number; most: number } | null;
  verdict: "better" | "worse" | "not shown" | "not judged, fewer than 6 rounds";
}

/** Menisk against one rival on one measure, each round read on its own machine and plan. */
export function judge(measure: Measure, rival: string, outcomes: readonly Outcome[]): Judged {
  const of = (round: number, contender: string) =>
    outcomes.find((o) => o.round === round && o.contender === contender);
  const pairs = [...new Set(outcomes.map(({ round }) => round))].flatMap((round) => {
    const mine = of(round, BALANCED);
    const other = of(round, rival);
    return mine && other ? [{ mine, other }] : [];
  });
  const sides = pairs.map(({ mine, other }) => sideOf(measure, mine, other));
  const count = (side: Side) => sides.filter((s) => s === side).length;
  const ratios = pairs
    .map(({ mine, other }) => measure.read(mine) / measure.read(other))
    .filter((ratio) => Number.isFinite(ratio) && ratio > 0);
  const needed = roundsNeeded(pairs.length);
  return {
    measure: measure.name,
    rival,
    better: count("better"),
    same: count("same"),
    worse: count("worse"),
    ratios:
      ratios.length > 0
        ? { median: median(ratios), least: Math.min(...ratios), most: Math.max(...ratios) }
        : null,
    verdict:
      pairs.length < LEAST_ROUNDS
        ? "not judged, fewer than 6 rounds"
        : count("better") >= needed
          ? "better"
          : count("worse") >= needed
            ? "worse"
            : "not shown",
  };
}
