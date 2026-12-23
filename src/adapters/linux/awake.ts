import { dlopen, FFIType } from "bun:ffi";
import { NoAnswer } from "../no-answer.ts";

const { i32, ptr } = FFIType;

/** `CLOCK_MONOTONIC` of <time.h>: on Linux it stops while the machine sleeps (not `/proc/uptime`, which counts it). */
const CLOCK_MONOTONIC = 1;
const MILLISECONDS_PER_SECOND = 1000n;
const NANOSECONDS_PER_MILLISECOND = 1_000_000n;
/** The C library under its names: glibc, then musl of each architecture. The first that loads is kept. */
const LIBC_NAMES = ["libc.so.6", "libc.musl-x86_64.so.1", "libc.musl-aarch64.so.1"];

/** `clock_gettime`, filling a `struct timespec` of two 64-bit integers: seconds, nanoseconds. */
type ClockGetTime = (clock: number, into: BigInt64Array) => number;

/** Binds `clock_gettime` of the library of this name; throws when it does not load. */
export type LoadLibc = (name: string) => ClockGetTime;

const loadLibc: LoadLibc = (name) =>
  dlopen(name, { clock_gettime: { args: [i32, ptr], returns: i32 } }).symbols.clock_gettime;

function boundTo(load: LoadLibc): ClockGetTime {
  for (const name of LIBC_NAMES) {
    try {
      return load(name);
    } catch {
      // Not the library of this system: the next name.
    }
  }
  throw new NoAnswer("Linux has no C library to read how long it has been awake from");
}

/**
 * The awake clock of Linux, in whole milliseconds. The library is loaded by the first reading, never at the load of
 * the program: a hook, which never reads it, cannot fail on a system where it does not load.
 */
export function awakeReader(load: LoadLibc = loadLibc): () => number {
  let clockGetTime: ClockGetTime | undefined;
  return () => {
    clockGetTime ??= boundTo(load);
    const time = new BigInt64Array(2);
    if (clockGetTime(CLOCK_MONOTONIC, time) !== 0) {
      throw new NoAnswer("Linux does not tell how long it has been awake");
    }
    const [seconds = 0n, nanoseconds = 0n] = time;
    return Number(seconds * MILLISECONDS_PER_SECOND + nanoseconds / NANOSECONDS_PER_MILLISECOND);
  };
}

export const awakeMilliseconds = awakeReader();
