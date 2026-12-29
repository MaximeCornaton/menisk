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

/** Where a rule found its command in the line, and the files the line may run when the rule reads them itself. */
export interface Found {
  index: number;
  0: string;
  targets?: readonly string[];
}

/**
 * What a rule looks for in a command: it is given the words joined by spaces, which is all a `RegExp` reads, and the
 * words themselves, for the reader of the tools.
 */
export interface Pattern {
  readonly source: string;
  exec(line: string, command: readonly string[]): Found | null;
}

/** What a command is. The first rule that applies to a command describes it. */
export interface Rule {
  /** Its name, for a person. */
  class: string;
  /** The reason of the rule, for the person who meets it. */
  why: string;
  match: Pattern;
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
}

/** The folder a command runs in: where it is, and what it holds. */
export interface Where extends Location {
  place: Place;
}

/** The figures of a heavy command before it is measured: GB, and minutes. */
export const LONG = { cost: 4, timeout: 30 } as const;

/** A command no rule describes. */
export const ANY_COMMAND: Rule = {
  class: "other",
  why: "nothing is known of this command",
  match: /^/,
  ...LONG,
  cached: false,
};

/** Whether a rule is the one of a command no rule describes, whose cost is a precaution until it is measured. */
export const describesNothing = ({ class: name }: Pick<Rule, "class">): boolean =>
  name === ANY_COMMAND.class;

export function isRefused(rule: Rule, allowed: boolean): boolean {
  return rule.refused === "always" || (rule.refused === "unless-allowed" && !allowed);
}
