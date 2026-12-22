import { type Clock, clock } from "./clock.ts";

/**
 * What a promise gives, or undefined when it takes longer than `milliseconds` of awake time: the limit counts the
 * time the machine runs, not the time it sleeps. A timer of the runtime may count the sleep or not, and fires early
 * after one; it is armed again for what is left whenever the clock says the time is not over, so no assumption is
 * made on it.
 */
export async function within<T>(
  milliseconds: number,
  promise: Promise<T>,
  at: Clock = clock,
): Promise<T | undefined> {
  const due = at.now().awake + milliseconds;
  let timer: Timer | undefined;
  const over = new Promise<undefined>((resolve) => {
    const arm = (wait: number) => {
      timer = setTimeout(() => {
        const left = due - at.now().awake;
        if (left > 0) arm(left);
        else resolve(undefined);
      }, wait);
    };
    arm(milliseconds);
  });
  try {
    return await Promise.race([promise, over]);
  } finally {
    clearTimeout(timer);
  }
}
