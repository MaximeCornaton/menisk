import { describesNothing } from "./default-rules.ts";
import type { Rule } from "./rule.ts";

/** Recent enough to follow a command that grows, long enough to remember its worst case. */
export const REMEMBERED_RUNS = 10;
/** A run that fails early needed little: only passes show what a command really needs. */
const PASSES_TO_TRUST = 3;
/** GB by which what a caller said must differ from the weight of its job before it is told that it was not used. */
export const SAID_MARGIN = 1;

export interface Run {
  /** The most memory it used, in GB. */
  peak: number;
  passed: boolean;
}

/** What past runs teach of a command. */
export interface Past {
  /** The last runs of this command in this place. */
  own: readonly Run[];
  /** The last runs of commands of its kind: the same program on other files (`shapeOf`). */
  alike: readonly Run[];
}

export interface Estimate {
  /** Memory in GB. */
  cost: number;
  from: "measured" | "alike" | "default";
}

interface Summary {
  highest: number;
  trusted: boolean;
}

function summary(runs: readonly Run[]): Summary {
  return {
    highest: Math.max(0, ...runs.map((run) => run.peak)),
    trusted: runs.filter((run) => run.passed).length >= PASSES_TO_TRUST,
  };
}

/**
 * The memory a job will need: the highest peak of the last runs of the same command in the same place. Until
 * enough of them passed, they may raise the figure to start from and never lower it: what the caller says
 * (`said`, `--cost`), else the cost of the rule. A command no rule describes, with nothing said of it, has no
 * figure to lean on: its kind decides, never below its own runs.
 */
export function estimate(past: Past, rule: Pick<Rule, "class" | "cost">, said?: number): Estimate {
  const own = summary(past.own);
  if (own.trusted) return { cost: own.highest, from: "measured" };
  const alike = summary(past.alike);
  if (said === undefined && describesNothing(rule) && alike.trusted)
    return { cost: Math.max(own.highest, alike.highest), from: "alike" };
  const start = said ?? rule.cost;
  if (own.highest > start) return { cost: own.highest, from: "measured" };
  return { cost: start, from: "default" };
}

/** Whether what the caller said was set aside by so much that it is told: its own runs measured the weight. */
export function setAside(said: number | undefined, weight: number): said is number {
  return said !== undefined && Math.abs(said - weight) > SAID_MARGIN;
}
