/**
 * The one judge of a cost: how many times the processor time of one act is that of another, both read in the same run.
 * The clock of a loaded machine would also count what the others did meanwhile.
 */

/** Milliseconds under which a time is noise: a reading does its act until the best one of the reference takes this long. */
const NOISE = 2;
/** The most times a reading does its act: past it, a reference that is still noise is taken as it is. */
const MOST_TIMES = 2 ** 24;
/** The best of this many readings of each act: the machine is shared, and the first ones wait for the compiler. */
const READS = 9;
/**
 * An act that still seems too slow is read up to this many times: what disturbs a reading only adds to it, so the best of
 * more comes nearer to the truth, which for an act that costs too much stays above the limit.
 */
const MOST_READS = 36;
/** Readings after which an act still `CLEARLY_OVER` times past the limit is not read again: no noise makes that up. */
const FIRST_READS = 3;
const CLEARLY_OVER = 2;
const MICROSECONDS_IN_A_MILLISECOND = 1000;
/** Milliseconds under which a single reading tells nothing: a shorter one is raised to it. */
const FINEST = 0.05;

/** The processor time of an act done `times` times, in milliseconds. */
function reading(act: () => void, times: number): number {
  const before = process.cpuUsage();
  for (let done = 0; done < times; done++) act();
  const { user, system } = process.cpuUsage(before);
  return (user + system) / MICROSECONDS_IN_A_MILLISECOND;
}

/**
 * The ratio of the two acts, each done `times` times a reading. The two are read in turn, and read again while the
 * ratio is not under `atMost`. Undefined once the best reading of the reference is noise: code that grew warm does the
 * act faster than when `times` was chosen, and both sides raised to `NOISE` would tell any cost as 1.
 */
function ratioOver(
  reference: () => void,
  subject: () => void,
  atMost: number,
  times: number,
): number | undefined {
  let bestReference = Number.POSITIVE_INFINITY;
  let bestSubject = Number.POSITIVE_INFINITY;
  let ratio = Number.POSITIVE_INFINITY;
  for (let read = 0; read < READS || (ratio >= atMost && read < MOST_READS); read++) {
    bestReference = Math.min(bestReference, reading(reference, times));
    if (bestReference < NOISE && times < MOST_TIMES) return undefined;
    bestSubject = Math.min(bestSubject, reading(subject, times));
    ratio = Math.max(bestSubject, NOISE) / Math.max(bestReference, NOISE);
    if (read + 1 >= FIRST_READS && ratio >= atMost * CLEARLY_OVER) break;
  }
  return ratio;
}

/** How many times longer `subject` takes than `reference`, judged against `atMost`. */
export function costRatio(reference: () => void, subject: () => void, atMost: number): number {
  for (let times = 1; ; times *= 2) {
    const ratio = ratioOver(reference, subject, atMost, times);
    if (ratio !== undefined) return ratio;
  }
}

/**
 * A first look at a cost, from one reading of each act: it ranks many pairs, so that `costRatio` judges only the worst.
 * It proves nothing.
 */
export const roughRatio = (reference: () => void, subject: () => void): number => {
  const short = Math.max(reading(reference, 1), FINEST);
  return reading(subject, 1) / short;
};
