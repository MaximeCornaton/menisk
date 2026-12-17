/** Recent enough to follow a command that grows, long enough to remember its worst case. */
export const REMEMBERED_RUNS = 10;
/** A run that fails early needed little: only passes show what a command really needs. */
const PASSES_TO_TRUST = 3;

export interface Run {
  /** The most memory it used, in GB. */
  peak: number;
  passed: boolean;
}

export interface Estimate {
  /** Memory in GB. */
  cost: number;
  from: "given" | "measured" | "default";
}

/**
 * The memory a job will need: the highest peak of the last runs of the same command in the
 * same place. Until enough of them passed, they may raise what its rule says and never lower it.
 */
export function estimate(runs: readonly Run[], fallback: number, given: number | null): Estimate {
  if (given !== null) return { cost: given, from: "given" };
  const highest = Math.max(0, ...runs.map((run) => run.peak));
  const trusted = runs.filter((run) => run.passed).length >= PASSES_TO_TRUST;
  if (trusted || highest > fallback) return { cost: highest, from: "measured" };
  return { cost: fallback, from: "default" };
}
