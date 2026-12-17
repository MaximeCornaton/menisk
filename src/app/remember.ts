import type { QueueStore, Remembered } from "../adapters/queue-store.ts";

/**
 * The history is what the queue knows least of itself: when it cannot be written, the job, its
 * estimate and its pass are still recorded, and the queue says so.
 */
export function remember(
  store: QueueStore,
  job: Remembered,
  say: (text: string) => void,
  now = Date.now(),
): void {
  try {
    store.remember(job, now);
  } catch (error) {
    say(
      `the queue has not recorded this job in its history: ${error instanceof Error ? error.message : error}`,
    );
  }
}
