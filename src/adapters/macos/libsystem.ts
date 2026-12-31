import { dlopen, FFIType } from "bun:ffi";
import { ERRNO_LOCATION } from "../posix/errno.ts";
import { LIB_SYSTEM } from "./library.ts";

const { ptr, u32, u64, u64_fast, i32 } = FFIType;

/**
 * The one load of libSystem, for everything that reads it: a second `dlopen` of the same library costs a
 * measurable part of a hook that runs before every command of an agent.
 */
export const { symbols: libSystem } = dlopen(LIB_SYSTEM, {
  sysctlbyname: { args: [ptr, ptr, ptr, ptr, u64], returns: i32 },
  __error: ERRNO_LOCATION,
  clock_gettime_nsec_np: { args: [u32], returns: u64_fast },
});
