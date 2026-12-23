import { clock } from "../adapters/clock.ts";
import type { QueueStore, Remembered } from "../adapters/queue-store.ts";

/**
 * After the transaction that decided or ended the job, never inside it: the history is what the queue
 * knows least of itself, and when it cannot be written (a full disk) the queue says so and nothing else
 * changes.
 */
export function remember(store: QueueStore, job: Remembered, say: (text: string) => void): void {
  try {
    store.remember(job, clock.now().wall);
  } catch (error) {
    say(
      `the queue has not recorded this job in its history: ${error instanceof Error ? error.message : error}`,
    );
  }
}
