/** In milliseconds. */
export const MINUTE = 60_000;

/** Minutes. A timer overflows after 24.8 days, and no job is worth a day of the machine. */
export const LONGEST_TIMEOUT = 24 * 60;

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
  /** Memory in GB, until the command has been measured enough. */
  cost: number;
  /** Minutes of run time, up to LONGEST_TIMEOUT. */
  timeout: number;
  /** A check: a pass of it is kept, and not run again on the same content. */
  cached: boolean;
  refused?: "always" | "unless-allowed";
}

/** The folder a command runs in. */
export interface Place {
  isFolder(path: string): boolean;
  repositoryHas(path: string): boolean;
}

export function isRefused(rule: Rule, allowed: boolean): boolean {
  return rule.refused === "always" || (rule.refused === "unless-allowed" && !allowed);
}
