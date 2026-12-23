import { elapsedHere } from "../domain/awake.ts";
import { type Clock, clock } from "./clock.ts";

/**
 * What a promise gives, or undefined when it takes longer than `milliseconds`: the limit counts the time the machine
 * runs, not the time it sleeps (`elapsedHere`). A timer of the runtime may count the sleep or not, and fires early
 * after one; it is armed again for what is left whenever the clock says the time is not over, so no assumption is
 * made on it.
 */
export async function within<T>(
  milliseconds: number,
  promise: Promise<T>,
  at: Clock = clock,
): Promise<T | undefined> {
  const start = at.now();
  let timer: Timer | undefined;
  const over = new Promise<undefined>((resolve) => {
    const arm = (wait: number) => {
      timer = setTimeout(() => {
        const left = milliseconds - elapsedHere(start, at.now());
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
