import { describesNothing } from "./default-rules.ts";
import { readsHigher } from "./memory.ts";
import type { Rule } from "./rule.ts";

/**
 * The runs of a command that are remembered whatever they show: recent enough to follow a command that grows, long
 * enough to remember its worst case. The last `PASSES_TO_TRUST` that showed the need are remembered beside them,
 * however old: a run that shows nothing never pushes out what trust rests on.
 */
export const REMEMBERED_RUNS = 10;
/**
 * A run that fails early needed little, and one of which the system did not tell all the memory needed more than
 * was seen: only the passes that were told in full show what a command really needs (`Run.showsNeed`).
 */
export const PASSES_TO_TRUST = 3;

export interface Run {
  /** The most memory it used, in GB. */
  peak: number;
  /** Whether `peak` is what the command needs. Else it only counts as a minimum: see `PASSES_TO_TRUST`. */
  showsNeed: boolean;
}

/** What past runs teach of a command. */
export interface Past {
  /** The remembered runs of this command in this place, the oldest first. */
  own: readonly Run[];
  /** The remembered runs of the plain command behind its wrappers (`plainOf`). */
  behind: readonly Run[];
  /** The remembered runs of commands of its kind: the same program on other files (`shapeOf`). */
  alike: readonly Run[];
}

/** What is known of a command that has never run, or of one whose history cannot be told. */
export const NO_PAST: Past = { own: [], behind: [], alike: [] };

export interface Estimate {
  /** Memory in GB. */
  cost: number;
  from: "given" | "measured" | "alike" | "default";
  /** The GB that were asked, when a run showed more: `cost` is then not what was asked. */
  overruled?: number;
}

interface Summary {
  highest: number;
  trusted: boolean;
}

function summary(runs: readonly Run[]): Summary {
  return {
    highest: Math.max(0, ...runs.map((run) => run.peak)),
    trusted: runs.filter((run) => run.showsNeed).length >= PASSES_TO_TRUST,
  };
}

/**
 * The runs an asked cost is held to: the newest that showed the need and those after it, or all while none did. A run
 * that shows nothing does not clear what stands before it, and its own high peak counts.
 */
function sinceNeed(runs: readonly Run[]): readonly Run[] {
  const newest = runs.findLastIndex((run) => run.showsNeed);
  return newest < 0 ? runs : runs.slice(newest);
}

/** What is known of a job apart from its past runs. */
interface Basis {
  /** What its rule says, in GB. */
  fallback: number;
  /** What the person asked, in GB. */
  given: number | null;
  /** No rule describes it. */
  unknown: boolean;
  /** Its rule speaks of its wrappers: the runs of the command behind them never lower it. */
  ofWrapper: boolean;
}

/** What is asked of a job apart from what its rule says. */
export type Asked = Pick<Basis, "given" | "ofWrapper">;

/** The basis of a job under its rule: the one place that reads a rule into what is weighed. */
export function basisOf({ class: name, cost }: Pick<Rule, "class" | "cost">, asked: Asked): Basis {
  return { ...asked, fallback: cost, unknown: describesNothing({ class: name }) };
}

/** A figure that past runs gave: said to be of this command only when one of its own runs has it. */
function measured({ own }: Past, cost: number): Estimate {
  return { cost, from: own.some((run) => run.peak === cost) ? "measured" : "alike" };
}

/**
 * What a job is booked at when its person asked `given` GB: that, until the newest runs of the command show more. Then
 * the highest peak of its remembered runs, and never what its rule says: a run that used a little more than asked is
 * no reason to book the precaution of a command not measured enough.
 */
function heldToRuns(past: Past, given: number): Estimate {
  if (!readsHigher(summary(sinceNeed(past.own)).highest, given))
    return { cost: given, from: "given" };
  return { ...measured(past, summary(past.own).highest), overruled: given };
}

/**
 * The memory a job will need: what was asked (`heldToRuns`), else the highest peak of the remembered runs of the same
 * command in the same place. Until enough of them show the need, they may raise what its rule says and never lower it,
 * and the runs of the command behind its wrappers stand with them. Those stand for them once trusted, unless the rule
 * speaks of the wrappers. A command no rule describes (`unknown`) has no rule to lean on: its kind decides, never below
 * the runs before it.
 */
export function estimate(past: Past, { fallback, given, unknown, ofWrapper }: Basis): Estimate {
  if (given !== null) return heldToRuns(past, given);
  const own = summary(past.own);
  if (own.trusted) return measured(past, own.highest);
  const behind = summary(past.behind);
  const highest = Math.max(own.highest, behind.highest);
  if (behind.trusted && !ofWrapper) return measured(past, highest);
  const alike = summary(past.alike);
  if (unknown && alike.trusted) return measured(past, Math.max(highest, alike.highest));
  if (highest > fallback) return measured(past, highest);
  return { cost: fallback, from: "default" };
}
