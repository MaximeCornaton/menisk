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
 * The memory a job will need: the highest peak of the last runs of the same command in the same place.
 * Until enough of them passed, they may raise `start` and never lower it. `start` is what is said of the command,
 * by its rule or by the caller (`--cost`): a word to begin with, which never hides a measure. A command nothing
 * is said of (`unknown`) has nothing to lean on: its kind decides, never below its own runs.
 */
export function estimate(past: Past, start: number, unknown: boolean): Estimate {
  const own = summary(past.own);
  if (own.trusted) return { cost: own.highest, from: "measured" };
  const alike = summary(past.alike);
  if (unknown && alike.trusted)
    return { cost: Math.max(own.highest, alike.highest), from: "alike" };
  if (own.highest > start) return { cost: own.highest, from: "measured" };
  return { cost: start, from: "default" };
}
