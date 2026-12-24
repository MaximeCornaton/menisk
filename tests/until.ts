import { SECOND } from "../src/domain/units.ts";

/** Milliseconds between two looks of a wait. */
const LOOK_INTERVAL = 50;
/** Milliseconds `until` waits before it fails the test. */
const UNTIL_BOUND = 20_000;

/** Something a wait reads: a value once it is true, false or undefined until then. */
type Reading<T> = () => T | false | undefined | Promise<T | false | undefined>;

/**
 * Waits up to `bound` ms for something to become true, and gives it; undefined when it did not happen in time.
 * A reading that is asked of a process is awaited, not taken for true.
 */
export async function within<T>(read: Reading<T>, bound: number): Promise<T | undefined> {
  for (const deadline = Date.now() + bound; Date.now() < deadline; await Bun.sleep(LOOK_INTERVAL)) {
    const value = await read();
    if (value) return value;
  }
  return undefined;
}

/** Waits for something to become true, and gives it; the test fails when it does not happen in time. */
export async function until<T>(read: Reading<T>): Promise<T> {
  const value = await within(read, UNTIL_BOUND);
  if (value === undefined) throw new Error(`it did not happen within ${UNTIL_BOUND / SECOND} s`);
  return value;
}
