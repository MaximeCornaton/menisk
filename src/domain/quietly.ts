/**
 * Does `step` and lets no failure out of it, for what is never worth more than the work it goes with, such as the record
 * of waits. Undefined when it failed.
 */
export function quietly<T>(step: () => T): T | undefined {
  try {
    return step();
  } catch {
    return undefined;
  }
}
