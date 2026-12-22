import { dlopen, FFIType } from "bun:ffi";
import { NoAnswer } from "../no-answer.ts";

const { i32, ptr } = FFIType;

/** `QueryUnbiasedInterruptTime` counts in units of 100 ns and stops while the machine sleeps or hibernates. */
const HUNDRED_NS_PER_MILLISECOND = 10_000n;

/** `QueryUnbiasedInterruptTime`, filling one 64-bit integer; it gives 0 when it fails. */
type QueryUnbiased = (into: BigUint64Array) => number;

/** Binds the function of kernel32; throws when it does not load. */
export type LoadQuery = () => QueryUnbiased;

const loadQuery: LoadQuery = () =>
  dlopen("kernel32.dll", { QueryUnbiasedInterruptTime: { args: [ptr], returns: i32 } }).symbols
    .QueryUnbiasedInterruptTime;

function boundTo(load: LoadQuery): QueryUnbiased {
  try {
    return load();
  } catch (error) {
    throw new NoAnswer("Windows has no function to read how long it has been awake from", {
      cause: error,
    });
  }
}

/**
 * The awake clock of Windows, in whole milliseconds. The library is bound by the first reading, never at the load
 * of the program, as on Linux.
 */
export function awakeReader(load: LoadQuery = loadQuery): () => number {
  let query: QueryUnbiased | undefined;
  return () => {
    query ??= boundTo(load);
    const time = new BigUint64Array(1);
    if (query(time) === 0) throw new NoAnswer("Windows does not tell how long it has been awake");
    return Number((time[0] ?? 0n) / HUNDRED_NS_PER_MILLISECOND);
  };
}

export const awakeMilliseconds = awakeReader();
