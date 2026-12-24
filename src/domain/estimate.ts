/** Recent enough to follow a command that grows, long enough to remember its worst case. */
export const REMEMBERED_RUNS = 10;
/** A run that fails early needed little: only passes show what a command really needs. */
const PASSES_TO_TRUST = 3;

export interface Run {
  /** The most memory it used, in GB. */
  peak: number;
  passed: boolean;
}

/** What past runs teach of a command. */
export interface Past {
  /** The last runs of this command in this place. */
  own: readonly Run[];
  /** The last runs of the plain command behind its wrappers (`plainOf`). */
  behind: readonly Run[];
  /** The last runs of commands of its kind: the same program on other files (`shapeOf`). */
  alike: readonly Run[];
}

/** What is known of a command that has never run, or of one whose history cannot be told. */
export const NO_PAST: Past = { own: [], behind: [], alike: [] };

export interface Estimate {
  /** Memory in GB. */
  cost: number;
  from: "given" | "measured" | "alike" | "default";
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
 * The memory a job will need: the highest peak of the last runs of the same command in the same place.
 * Until enough of them passed, they may raise what its rule says and never lower it, and the runs of the command behind
 * its wrappers stand with them. A command no rule describes (`unknown`) has no rule to lean on: its kind decides, never
 * below the runs before it.
 */
export function estimate(
  past: Past,
  fallback: number,
  given: number | null,
  unknown: boolean,
): Estimate {
  if (given !== null) return { cost: given, from: "given" };
  const own = summary(past.own);
  if (own.trusted) return { cost: own.highest, from: "measured" };
  const behind = summary(past.behind);
  const highest = Math.max(own.highest, behind.highest);
  if (behind.trusted) return { cost: highest, from: "alike" };
  const alike = summary(past.alike);
  if (unknown && alike.trusted) return { cost: Math.max(highest, alike.highest), from: "alike" };
  if (highest > fallback) return { cost: highest, from: "measured" };
  return { cost: fallback, from: "default" };
}
