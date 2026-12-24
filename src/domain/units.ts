/** The units of time and of memory, and no other value: every limit and measure is written with them. */

/** In milliseconds. */
export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 86_400_000;

export const NANOSECONDS_PER_MILLISECOND = 1_000_000;

export const BYTES_PER_KB = 1024;
export const BYTES_PER_GB = BYTES_PER_KB ** 3;
