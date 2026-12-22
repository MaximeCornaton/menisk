/** Milliseconds between two readings of a clock that may have been set back: never below 0. */
export const elapsed = (from: number, to: number) => Math.max(0, to - from);

/**
 * A look at time that was written down: `wall` places an event in the calendar and orders events; `awake` counts
 * the milliseconds the machine has run since it started, and stops while it sleeps. `awake` is null when the awake
 * clock was not read (an older menisk wrote the row, or the machine cannot read it): it is never the wall clock
 * under another name, so a value of one scale is never read as the other.
 */
export interface Stamp {
  wall: number;
  awake: number | null;
}

/** A look at time in this process: a stamp, and `local`, the milliseconds this process has run (never stored). */
export interface Reading extends Stamp {
  local: number;
}

/** What passed between two stamps, as each clock tells it. `awake` is null unless the two can be compared on it. */
export interface Span {
  wall: number;
  awake: number | null;
}

/** The one place where the awake clock is compared: both stamps know it, and the later is not before the earlier. */
export function spanBetween(
  { wall: from, awake: awakeFrom }: Stamp,
  { wall: to, awake: awakeTo }: Stamp,
): Span {
  const comparable = awakeFrom !== null && awakeTo !== null && awakeTo >= awakeFrom;
  return { wall: elapsed(from, to), awake: comparable ? awakeTo - awakeFrom : null };
}

/** A span with an awake time. The one predicate that tells it from a span that only the calendar measured. */
export const isMeasured = (span: Span): span is Span & { awake: number } => span.awake !== null;

/** The one place that chooses the number of a span: awake time when it is known, the calendar otherwise. */
export function duration(span: Span): number {
  return isMeasured(span) ? span.awake : span.wall;
}

/**
 * How long ago a stamp was, for a stamp that another process may have written: the only rule of an age and of a
 * limit that is read across processes. The calendar is the one clock they share, so it is what an age falls back to.
 */
export function lasted(stamp: Stamp, now: Stamp): number {
  return duration(spanBetween(stamp, now));
}

/**
 * How long this process has waited since a reading of its own: the only rule of a duration inside one process
 * (`within`, `climb`, `whileBusy`). It falls back to the milliseconds this process has run, which no change of the
 * calendar moves, and never to the calendar.
 */
export function elapsedHere(start: Reading, now: Reading): number {
  const span = spanBetween(start, now);
  return isMeasured(span) ? span.awake : elapsed(start.local, now.local);
}
