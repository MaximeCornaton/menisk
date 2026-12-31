import { FFIType, type Pointer, read } from "bun:ffi";

/** What gives where the C library keeps `errno`: each system has its own name for it. */
export const ERRNO_LOCATION = { args: [], returns: FFIType.ptr } as const;

/** `bun:ffi` does not give `errno` with an answer: it is read where it lies, right after the call that failed. */
export function errnoAt(location: () => Pointer | bigint | null): number | undefined {
  const address = location();
  return typeof address === "number" ? read.i32(address) : undefined;
}
