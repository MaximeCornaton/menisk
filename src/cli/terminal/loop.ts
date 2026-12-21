/**
 * The one loop of a live screen: a reading, then a wait, then a reading again. One loop and one timer by
 * construction: `start` while a reading is in flight starts nothing, since that reading sets the next timer
 * itself when it ends, and `stop` leaves it nothing to set. So pausing and resuming at any moment, in a reading
 * or between two, never makes two loops. A reading is used only while the loop runs: one that ends after `stop`
 * is shown to no one and fails no one, since whoever stopped the loop owns what happens next.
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
  const tick = async () => {
    if (reading) return;
    reading = true;
    try {
      await read();
      if (!running) return;
      show();
    } catch (error) {
      if (!running) return;
      running = false;
      return failed(error);
    } finally {
      reading = false;
    }
    clearTimeout(timer);
    if (running) timer = setTimeout(tick, every);
  };
  return {
    start() {
      running = true;
      clearTimeout(timer);
      void tick();
    },
    stop() {
      running = false;
      clearTimeout(timer);
    },
  };
}
