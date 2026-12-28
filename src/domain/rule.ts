import type { Location } from "./task.ts";

/** Minutes. A timer overflows after 24.8 days, and no job is worth a day of the machine. */
export const LONGEST_TIMEOUT = 24 * 60;

/** A memory, a count of days: the number is finite and above 0. The only judge of it, for the file and the command line. */
export function isPositive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Whether this is a time limit a timer can hold. */
export function isTimeout(value: unknown): value is number {
  return isPositive(value) && value <= LONGEST_TIMEOUT;
}

/** The ways a rule refuses, the strictest first: one that nothing lifts, then one that the caller may lift. */
export const REFUSALS = ["always", "unless-allowed"] as const;

/** What a command is. The first rule that applies to a command describes it. */
export interface Rule {
  /** Its name, for a person. */
  class: string;
  /** The reason of the rule, for the person who meets it. */
  why: string;
  match: RegExp;
  /** Applies only when every target of the command is a file, one of them matching this. */
  onlyFiles?: RegExp;
  /** Applies only in a repository whose top folder holds this path. */
  repositoryHas?: string;
  /**
   * Applies only in a repository, and only when its folder matches this. The folder is relative to the
   * top of the repository, with a trailing slash, and empty at the top: `^(apps/a/)?$` is the top and `apps/a`.
   */
  folder?: RegExp;
  /** Memory in GB, until the command has been measured enough. */
  cost: number;
  /** Minutes of run time, up to LONGEST_TIMEOUT. */
  timeout: number;
  /** A check: a pass of it is kept, and not run again on the same content. */
  cached: boolean;
  refused?: (typeof REFUSALS)[number];
}

/** How strictly a rule refuses, 0 for one that does not. */
const strictnessOf = ({ refused }: Rule): number =>
  refused ? REFUSALS.length - REFUSALS.indexOf(refused) : 0;
/** Whether a rule refuses what another would let run, at least with the leave of the caller. */
export const refusesMore = (one: Rule, other: Rule): boolean =>
  strictnessOf(one) > strictnessOf(other);

/** The rule of a line, and which of its readings chose it. */
export interface ChosenRule {
  rule: Rule;
  /** It applies to the line as written and not to the command behind its wrappers: it speaks of the wrapper. */
  ofWrapper: boolean;
}

/** What the folder a command runs in can say about paths. */
export interface Place {
  isFolder(path: string): boolean;
  repositoryHas(path: string): boolean;
  /** Whether a program of this name can be started: installed by the packages here or above, or in the path. */
  finds(program: string): boolean;
}

/** A rule of Menisk itself. */
export interface BuiltInRule extends Rule {
  /** Applies only where none of these programs is found. */
  without?: readonly string[];
}

/** The folder a command runs in: where it is, and what it holds. */
export interface Where extends Location {
  place: Place;
}

export function isRefused(rule: Rule, allowed: boolean): boolean {
  return rule.refused === "always" || (rule.refused === "unless-allowed" && !allowed);
}
