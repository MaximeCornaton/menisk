/**
 * The one judge of a cost: how many times the processor time of one act is that of another, both read in the same run.
 * The clock of a loaded machine would also count what the others did meanwhile.
 */

/** Milliseconds under which a time is noise: a reading repeats its act until the reference takes this long. */
const NOISE = 2;
/** The best of this many readings of each act: the machine is shared, and the first ones wait for the compiler. */
const READS = 9;
/**
 * An act that still seems too slow is read up to this many times: what disturbs a reading only adds to it, so the best of
 * more comes nearer to the truth, which for an act that costs too much stays above the limit.
 */
const MOST_READS = 36;
const MICROSECONDS_IN_A_MILLISECOND = 1000;

/** The processor time of an act done `times` times, in milliseconds. */
function reading(act: () => void, times: number): number {
  const before = process.cpuUsage();
  for (let done = 0; done < times; done++) act();
  const { user, system } = process.cpuUsage(before);
  return (user + system) / MICROSECONDS_IN_A_MILLISECOND;
}

/**
 * How many times longer `subject` takes than `reference`. The two are read in turn, and read again while the ratio is
 * not under `atMost`.
 */
export function costRatio(reference: () => void, subject: () => void, atMost: number): number {
  let times = 1;
  while (reading(reference, times) < NOISE) times *= 2;
  let bestReference = Number.POSITIVE_INFINITY;
  let bestSubject = Number.POSITIVE_INFINITY;
  let ratio = Number.POSITIVE_INFINITY;
  for (let read = 0; read < READS || (ratio >= atMost && read < MOST_READS); read++) {
    bestReference = Math.min(bestReference, reading(reference, times));
    bestSubject = Math.min(bestSubject, reading(subject, times));
    ratio = Math.max(bestSubject, NOISE) / Math.max(bestReference, NOISE);
  }
  return ratio;
}
