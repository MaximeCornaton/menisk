/**
 * The one loop of a live screen: a reading, then a wait, then a reading again. One loop and one timer by
 * construction: `start` while a reading is in flight starts nothing, since that reading sets the next timer
 * itself when it ends, and `stop` leaves it nothing to set. So pausing and resuming at any moment, in a reading
 * or between two, never makes two loops. A reading is used only by the run that began it: one that ends after
 * `stop`, even when `start` came since, is shown to no one and fails no one, since whoever stopped the loop owns
 * what happens next; the run that follows reads again at once.
 */
export interface Loop {
  /** Reads now, then every `every` milliseconds, until `stop`. */
  start: () => void;
  /** No new reading begins; one in flight ends and is not followed by another. */
  stop: () => void;
}

export function loopOf(
  read: () => Promise<void> | void,
  /** What shows a reading that ended while the loop ran. */
  show: () => void,
  every: number,
  /** What a reading threw while the loop ran: the loop is stopped before it is told. */
  failed: (error: unknown) => void,
): Loop {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let reading = false;
  /** Which run of the loop a reading belongs to: every `stop` ends a run. */
  let run = 0;
  const tick = async () => {
    if (reading) return;
    reading = true;
    const mine = run;
    try {
      await read();
      if (mine === run) show();
    } catch (error) {
      if (mine === run) {
        running = false;
        return failed(error);
      }
    } finally {
      reading = false;
    }
    clearTimeout(timer);
    if (running) timer = setTimeout(tick, mine === run ? every : 0);
  };
  return {
    start() {
      running = true;
      clearTimeout(timer);
      void tick();
    },
    stop() {
      running = false;
      run++;
      clearTimeout(timer);
    },
  };
}
